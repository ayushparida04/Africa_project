from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from geoalchemy2.elements import WKTElement
from sqlalchemy.orm import Session

from ..auth_dependencies import require_roles
from ..database import get_db
from ..models import Seed, UserAccount
from ..schemas import SeedFeatureCollection, SeedUseInModelUpdate

router = APIRouter(tags=["seeds"])

_DUPLICATE_TOL = 0.0001  # ~11 m; matches prior SQL between() window


def _has_seed_near(db: Session, latitude: float, longitude: float) -> bool:
    for s in db.query(Seed).all():
        if abs(s.latitude - latitude) <= _DUPLICATE_TOL and abs(
            s.longitude - longitude
        ) <= _DUPLICATE_TOL:
            return True
    return False


@router.post("/seeds")
def create_seeds(
    payload: SeedFeatureCollection,
    db: Session = Depends(get_db),
    _: UserAccount = Depends(require_roles("admin")),
):
    inserted = 0
    skipped = 0
    new_seeds: list[Seed] = []

    for feature in payload.features:
        if feature.geometry.type != "Point" or len(feature.geometry.coordinates) != 2:
            skipped += 1
            continue

        longitude, latitude = feature.geometry.coordinates
        props = feature.properties

        if props.label not in (0, 1):
            skipped += 1
            continue

        # Block duplicates: skip if a seed within ~11m already exists
        if _has_seed_near(db, latitude, longitude):
            skipped += 1
            continue

        seed = Seed(
            site_id=props.site_id,
            longitude=longitude,
            latitude=latitude,
            label=props.label,
            class_name=props.class_name,
            date_found=props.date_found,
            source_file=props.source_file,
            notes=props.notes,
            use_in_model=props.use_in_model,
            geom=WKTElement(f"POINT({longitude} {latitude})", srid=4326),
            created_at=datetime.utcnow(),
        )
        new_seeds.append(seed)
        inserted += 1

    if new_seeds:
        db.add_all(new_seeds)
        db.commit()

    total_seeds = db.query(Seed).count()

    return {"inserted": inserted, "skipped": skipped, "total_seeds": total_seeds}


@router.get("/seeds")
def list_seeds(
    label: int | None = Query(default=None, ge=0, le=1),
    db: Session = Depends(get_db),
    _: UserAccount = Depends(require_roles("admin")),
):
    query = db.query(Seed)
    if label is not None:
        query = query.filter_by(label=label)

    seeds = query.all()
    features = []
    for seed in seeds:
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "id": str(seed.id),
                    "site_id": seed.site_id,
                    "label": seed.label,
                    "class_name": seed.class_name,
                    "date_found": seed.date_found.isoformat()
                    if seed.date_found
                    else None,
                    "source_file": seed.source_file,
                    "notes": seed.notes,
                    "use_in_model": seed.use_in_model,
                    "created_at": seed.created_at.isoformat(),
                },
                "geometry": {
                    "type": "Point",
                    "coordinates": [seed.longitude, seed.latitude],
                },
            }
        )

    return {"type": "FeatureCollection", "features": features}


@router.delete("/seeds/{seed_id}", status_code=204)
def delete_seed(
    seed_id: UUID,
    db: Session = Depends(get_db),
    _: UserAccount = Depends(require_roles("admin")),
):
    seed = db.query(Seed).filter_by(id=seed_id).first()
    if not seed:
        raise HTTPException(status_code=404, detail="Seed not found.")
    db.delete(seed)
    db.commit()


@router.patch("/seeds/{seed_id}")
def patch_seed(
    seed_id: UUID,
    payload: SeedUseInModelUpdate,
    db: Session = Depends(get_db),
    _: UserAccount = Depends(require_roles("admin")),
):
    """Persist ``use_in_model`` with a bulk UPDATE so toggles reliably affect pipeline runs."""
    updated = db.query(Seed).filter_by(id=seed_id).update(
        {"use_in_model": payload.use_in_model},
        synchronize_session=False,
    )
    if updated == 0:
        raise HTTPException(status_code=404, detail="Seed not found.")
    db.commit()
    return {
        "id": str(seed_id),
        "use_in_model": payload.use_in_model,
    }


@router.get("/seeds/sample")
def sample_seed_payload():
    return {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {
                    "site_id": "KE-001",
                    "label": 1,
                    "class_name": "positive",
                    "date_found": "2025-05-20",
                    "source_file": "kenya_seeds.geojson",
                    "notes": "Standing water near croplands",
                    "use_in_model": True,
                },
                "geometry": {"type": "Point", "coordinates": [36.8219, -1.2921]},
            }
        ],
    }
