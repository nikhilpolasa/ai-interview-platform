import logging

from fastapi import APIRouter, HTTPException, UploadFile

from app.schemas.resume import ResumeAnalyzeRequest, ResumeProfile
from app.services.resume_analyzer import analyze_resume_text
from app.services.pdf_extractor import extract_pdf, PDFCapacityError
from starlette.concurrency import run_in_threadpool


router = APIRouter(
    prefix="/resume",
    tags=["Resume"]
)

logger = logging.getLogger(__name__)


@router.post("/extract")
async def extract_resume(file: UploadFile):
    if file.content_type != "application/pdf":
        raise HTTPException(
            status_code=400,
            detail="Only PDF files are supported"
        )

    contents = await file.read(5242881)
    if len(contents) > 5242880:
        raise HTTPException(status_code=413, detail='PDF exceeds 5 MiB')

    try:
        parsed = await run_in_threadpool(extract_pdf, contents)

    except PDFCapacityError:
        raise HTTPException(status_code=503, detail='Parser temporarily busy', headers={'Retry-After':'2'})
    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Unable to read the PDF"
        )

    return {"filename": "resume.pdf", **parsed}


@router.post(
    "/analyze",
    response_model=ResumeProfile
)
def analyze_resume(request: ResumeAnalyzeRequest):
    try:
        return analyze_resume_text(request.text)

    except Exception:
        logger.warning("Resume analysis failed")

        raise HTTPException(
            status_code=502,
            detail="Unable to analyze resume"
        )
