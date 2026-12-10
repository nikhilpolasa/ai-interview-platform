from pathlib import Path
import json
import sys
import re
import pymupdf as fitz

root = Path(sys.argv[1])
cases = json.loads((root / "offline-report-cases.json").read_text(encoding="utf-8"))


def normalized(text):
    return re.sub(r"\s+", " ", text).strip()

def without_layout_space(text):
    return re.sub(r"\s+", "", text)

def body_text(doc):
    page_text = []
    for page in doc:
        text = page.get_text()
        text = re.sub(r"Aperture\s*\|\s*Interview report", "", text)
        text = re.sub(r"Page \d+ of \d+", "", text)
        page_text.append(text)
    return normalized(" ".join(page_text))


for case in cases:
    name = case["name"]
    report = case["view"]
    presentation = report["presentation"]
    summary = report["summary"]
    with fitz.open(root / (name + ".pdf")) as first, fitz.open(root / (name + "-repeat.pdf")) as repeat:
        assert first.page_count > 0
        text = body_text(first)
        assert text == body_text(repeat)
        assert str(presentation["role"]) in text
        assert str(presentation["source"]) in text
        assert f'{summary["primaryAsked"]} of {summary["plannedPrimaryQuestions"]} primary questions' in text
        assert f'{summary["evaluated"]} of {summary["answered"]} answers assessed' in text
        assert ("Partial report" in text) == presentation["partial"]
        for row in presentation["rows"]:
            assert normalized(row["question"]) in text
            if row["answer"]:
                # A very long unbroken SQL comment may wrap inside a token.
                if name == "mock-sql-workspace":
                    assert without_layout_space(row["answer"]) in without_layout_space(text)
                else:
                    assert normalized(row["answer"]) in text
            if row["score"] is not None:
                assert f'{row["score"]}/10' in text
        for item in (summary.get("detail") or {}).get("priorities", []):
            assert normalized(item["exercise"]) in text
        if name == "mock-long":
            assert first.page_count > 1
            assert "ending Ω café." in text
            assert "<img src=file:///sentinel-path>" in text
        if name == "mock-sql-workspace":
            query = summary["detail"]["answers"][0]["sql"]["query"]
            assert without_layout_space(query) in without_layout_space(text)
            assert "Browser results are unverified and excluded from scoring." in text
        assert first.metadata["title"].startswith("Aperture")
        assert first.metadata["author"] == "Aperture"
        assert first.xref_get_key(first.pdf_catalog(), "Lang")[1] == "en"
        assert first.xref_get_key(first.pdf_catalog(), "StructTreeRoot")[0] == "xref"
        assert first.get_toc()
        named_destinations = first.resolve_names()
        for page in first:
            assert abs(page.rect.width - 595.3) < 2 and abs(page.rect.height - 841.9) < 2
            assert f"Page {page.number + 1} of {first.page_count}" in normalized(page.get_text())
            assert all(link["kind"] == fitz.LINK_GOTO or (
                link["kind"] == fitz.LINK_NAMED and link.get("nameddest") in named_destinations
            ) for link in page.get_links())
        for index in sorted({0, first.page_count // 2, first.page_count - 1}):
            first[index].get_pixmap(matrix=fitz.Matrix(1.4, 1.4)).save(root / f"{name}-page-{index+1}.png")
        print(f"{name}: {first.page_count} A4 pages, tagged and outlined, text and parity checks passed")
