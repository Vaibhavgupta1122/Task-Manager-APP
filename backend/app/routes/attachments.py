"""
Attachments API routes
Handles file upload/download via Supabase Storage
"""
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from typing import Optional, List
from app.middleware.auth import get_current_user
from app.logger import logger

router = APIRouter()


class UploadUrlRequest(BaseModel):
    filename: str
    ticketId: Optional[str] = None
    contentType: Optional[str] = None
    sizeBytes: Optional[int] = None
    scope: str = "ticket"


class AttachmentRegisterRequest(BaseModel):
    storagePath: str
    filename: str
    ticketId: Optional[str] = None
    contentType: Optional[str] = None
    sizeBytes: Optional[int] = None


@router.post("/upload-url")
async def create_upload_url(
    request: UploadUrlRequest,
    current_user: dict = Depends(get_current_user)
):
    """Generate presigned URL for file upload"""
    return {
        "uploadUrl": f"https://example.com/upload/{request.filename}",
        "storagePath": f"uploads/{request.filename}"
    }


@router.post("")
async def register_attachment(
    request: AttachmentRegisterRequest,
    current_user: dict = Depends(get_current_user)
):
    """Register attachment metadata in database"""
    return {
        "id": "mock-attachment-id",
        "filename": request.filename,
        "storagePath": request.storagePath
    }


@router.get("/ticket/{ticketId}")
async def list_ticket_attachments(
    ticketId: str,
    current_user: dict = Depends(get_current_user)
):
    """List all attachments for a ticket"""
    return {"attachments": []}


@router.get("/{attachmentId}/download-url")
async def get_download_url(
    attachmentId: str,
    current_user: dict = Depends(get_current_user)
):
    """Get presigned download URL for attachment"""
    return {
        "downloadUrl": f"https://example.com/download/{attachmentId}",
        "expiresIn": 3600
    }

