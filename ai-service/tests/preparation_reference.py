"""No provider/config imports: real parser and deterministic planner for Node fixtures."""
import json
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.services.pdf_extractor import extract_pdf
from app.schemas.interview import InterviewPlanRequest
from app.services.interview_planner import create_interview_plan

if sys.argv[1] == 'pdf':
    print(json.dumps({'filename':'resume.pdf', **extract_pdf(sys.stdin.buffer.read(5242881))}))
else:
    print(create_interview_plan(InterviewPlanRequest.model_validate(json.load(sys.stdin))).model_dump_json())
