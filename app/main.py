from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .database import init_db
from .routers import admin, auth, data_quality, health, pipeline, regions, seeds, targets

app = FastAPI(title="Malaria Habitat Similarity Detection API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup():
    init_db()


app.include_router(health.router)
app.include_router(auth.router)
app.include_router(seeds.router)
app.include_router(pipeline.router)
app.include_router(targets.router)
app.include_router(admin.router)
app.include_router(regions.router)
app.include_router(data_quality.router)
