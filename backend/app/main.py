import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse
from sqlalchemy.exc import IntegrityError

from .config import settings
from .routers import appointments, auth, billing, cases, clients, dashboard, documents, drafting, hearings, masters, system, tasks, users
from .services.jobs import scheduler_loop
from .services.seed import init_db

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("advocate")


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    task = asyncio.create_task(scheduler_loop()) if settings.ENABLE_SCHEDULER else None
    yield
    if task:
        task.cancel()


app = FastAPI(title=settings.APP_NAME, version="1.0.0", lifespan=lifespan,
              docs_url="/api/docs", openapi_url="/api/openapi.json", redoc_url=None)

# CORS_ORIGINS="*" allows any site. Browsers refuse a literal "*" together with cookies, so in that case
# the caller's origin is echoed back (allow_origin_regex), which keeps cookie logins working.
_allow_all = "*" in settings.CORS_ORIGINS
app.add_middleware(
    CORSMiddleware,
    allow_origins=[] if _allow_all else settings.CORS_ORIGINS,
    allow_origin_regex=r"https?://.*" if _allow_all else None,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("Referrer-Policy", "same-origin")
    if request.url.path.startswith("/api/") and "cache-control" not in response.headers:
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(IntegrityError)
async def integrity_error(request: Request, exc: IntegrityError):
    log.warning("Integrity error on %s: %s", request.url.path, exc.orig)
    return JSONResponse(status_code=409, content={"detail": "This record conflicts with existing data "
                                                           "(duplicate or still in use)."})


for module in (auth, users, appointments, dashboard, clients, cases, hearings, tasks, documents, drafting, billing, masters, system):
    app.include_router(module.router)


@app.get("/api/health")
def health():
    return {"status": "ok", "app": settings.APP_NAME}


@app.get("/", include_in_schema=False)
@app.get("/docs", include_in_schema=False)
def docs_redirect():
    return RedirectResponse("/api/docs")
