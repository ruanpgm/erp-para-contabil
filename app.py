"""Stateless web demonstration of the ERP to accounting CSV validation."""

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from main import processar


ROOT = Path(__file__).parent
PUBLIC = ROOT / "public"
DATA = ROOT / "dados"

app = FastAPI(title="Laboratório ERP para contábil", docs_url=None, redoc_url=None)
if PUBLIC.is_dir():
    app.mount("/assets", StaticFiles(directory=PUBLIC), name="assets")


class Inputs(BaseModel):
    lancamentos: str = Field(min_length=1, max_length=1_000_000)
    depara: str = Field(min_length=1, max_length=1_000_000)


@app.get("/", include_in_schema=False)
def home():
    return FileResponse(PUBLIC / "index.html")


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/examples/{kind}")
def examples(kind: str):
    if kind not in {"valid", "invalid", "valid_sep"}:
        raise HTTPException(404, "Exemplo não encontrado.")
    files = {
        "valid": ("lancamentos_corrigido.csv", "de_para_completo.csv"),
        "invalid": ("lancamentos.csv", "de_para.csv"),
        "valid_sep": ("lancamentos_setembro.csv", "de_para_completo.csv"),
    }
    lancamentos_file, depara_file = files[kind]
    return {
        "lancamentos": (DATA / lancamentos_file).read_text(encoding="utf-8-sig"),
        "depara": (DATA / depara_file).read_text(encoding="utf-8-sig"),
    }


@app.post("/api/process")
def process(inputs: Inputs):
    try:
        result = processar(inputs.lancamentos, inputs.depara)
    except ValueError as error:
        return {"valid": False, "competencia": None, "total": 0, "errors": [str(error)], "csv": None}
    return {
        "valid": not result["erros"],
        "competencia": result["competencia"].strftime("%m/%Y"),
        "filename": f"contabil_{result['competencia']:%Y%m}.csv" if not result["erros"] else None,
        "total": result["total"],
        "errors": result["erros"],
        "csv": result["csv"],
    }
