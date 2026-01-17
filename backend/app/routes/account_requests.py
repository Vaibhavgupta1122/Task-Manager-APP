"""
Account Requests API routes
Handles new account creation requests
"""
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from typing import Optional, List
from app.middleware.auth import get_current_user
from app.logger import logger

router = APIRouter()


class AccountRequestCreate(BaseModel):
    name: str
    empCode: str
    department: str
    designation: str
    headCount: int
    reportingToId: Optional[str] = None


class AccountRequestUpdate(BaseModel):
    name: Optional[str] = None
    designation: Optional[str] = None
    headCount: Optional[int] = None
    reportingToId: Optional[str] = None


@router.get("")
async def list_account_requests(current_user: dict = Depends(get_current_user)):
    """List all account requests"""
    return {"accountRequests": []}


@router.get("/{requestId}")
async def get_account_request(
    requestId: str,
    current_user: dict = Depends(get_current_user)
):
    """Get account request by ID"""
    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="Account request not found"
    )


@router.get("/preview-code/{department}")
async def preview_department_code(
    department: str,
    current_user: dict = Depends(get_current_user)
):
    """Preview department code for new account"""
    return {"departmentCode": f"{department[:3].upper()}-001"}


@router.post("")
async def create_account_request(
    request: AccountRequestCreate,
    current_user: dict = Depends(get_current_user)
):
    """Create new account request"""
    return {
        "accountRequest": {
            "id": "mock-request-id",
            "name": request.name,
            "department": request.department,
            "createdAt": "2024-01-01T00:00:00Z"
        }
    }


@router.patch("/{requestId}")
async def update_account_request(
    requestId: str,
    update: AccountRequestUpdate,
    current_user: dict = Depends(get_current_user)
):
    """Update account request"""
    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="Account request not found"
    )


@router.delete("/{requestId}")
async def delete_account_request(
    requestId: str,
    current_user: dict = Depends(get_current_user)
):
    """Delete account request"""
    return {"message": "Account request deleted"}

