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


class SeedFeature(BaseModel):
    type: Literal["Feature"]
    properties: SeedProperties
    geometry: GeoJSONPoint


class SeedFeatureCollection(BaseModel):
    type: Literal["FeatureCollection"]
    features: list[SeedFeature]


class TargetStatusUpdate(BaseModel):
    status: Literal["pending", "treated", "cleared"]


class TargetResponse(BaseModel):
    id: UUID
    longitude: float
    latitude: float
    priority_score: float
    status: str
    cluster_id: int | None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}
