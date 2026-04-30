import os

from dotenv import load_dotenv

load_dotenv()

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql+psycopg2://postgres:password@localhost:5432/malaria_db",
)
ENVIRONMENT = os.getenv("ENVIRONMENT", "development")
DEBUG = os.getenv("DEBUG", "false").lower() == "true"
GEE_PROJECT_ID = os.getenv("GEE_PROJECT_ID")
GEE_SERVICE_ACCOUNT_EMAIL = os.getenv("GEE_SERVICE_ACCOUNT_EMAIL")
GEE_SERVICE_ACCOUNT_FILE = os.getenv("GEE_SERVICE_ACCOUNT_FILE")

# 0–100 risk: classify as high-risk when score >= this value (default 50 = "50% and above").
TARGET_HIGH_RISK_MIN = float(os.getenv("TARGET_HIGH_RISK_MIN", "50"))
