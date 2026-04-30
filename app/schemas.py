from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


class GeoJSONPoint(BaseModel):
    type: Literal["Point"]
    coordinates: list[float] = Field(..., min_length=2, max_length=2)


class SeedProperties(BaseModel):
    site_id: str
    label: int
    class_name: str
    date_found: date | None = None
    source_file: str | None = None
    notes: str | None = None
    use_in_model: bool = Field(
        default=True,
        description="When false, the seed is kept but excluded from all model runs.",
    )


class SeedUseInModelUpdate(BaseModel):
    use_in_model: bool


class SeedFeature(BaseModel):
    type: Literal["Feature"]
    properties: SeedProperties
    geometry: GeoJSONPoint


class SeedFeatureCollection(BaseModel):
    type: Literal["FeatureCollection"]
    features: list[SeedFeature]


class RegionSelector(BaseModel):
    country: str
    state: str | None = None
    district: str | None = None
    bbox: list[float] | None = Field(default=None, min_length=4, max_length=4)


class GEEPipelineRequest(BaseModel):
    region: RegionSelector


class TargetStatusUpdate(BaseModel):
    """Partial update payload for an operational target.

    Every field is optional so the field-worker UI can patch any combination of
    status, notes, and proof photo independently. Photos are accepted as
    base64 / data-URL strings (or null to clear).
    """

    status: Literal["pending", "in_progress", "treated", "cleared"] | None = None
    notes: str | None = None
    proof_photo: str | None = None


class TargetResponse(BaseModel):
    id: UUID
    longitude: float
    latitude: float
    priority_score: float
    status: str
    cluster_id: int | None
    notes: str | None = None
    proof_photo: str | None = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}
