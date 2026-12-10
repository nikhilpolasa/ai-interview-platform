from fastapi import FastAPI

from app.api.resume import router as resume_router
from app.api.interview import router as interview_router
from app.upload_limit import PDFUploadLimit
from app.interview_provider import interview_provider_admission

app = FastAPI(
    title="AI Interview Service",
    version="0.1.0"
)


app.include_router(resume_router)
app.add_middleware(PDFUploadLimit)

app.include_router(interview_router)
app.middleware("http")(interview_provider_admission)

@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "service": "ai-service"
    }
