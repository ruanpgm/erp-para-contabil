"""Valida lançamentos do ERP e gera o arquivo do sistema contábil.

O núcleo aceita CSVs em memória e devolve erros ou o CSV gerado.
A interface de terminal permanece disponível para a demonstração local.
"""

import csv
import hashlib
import io
import sys
from collections import defaultdict
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path


RAIZ = Path(__file__).parent
ENTRADA = RAIZ / "dados" / "lancamentos.csv"
DEPARA = RAIZ / "dados" / "de_para.csv"
if len(sys.argv) > 2:
    ENTRADA, DEPARA = Path(sys.argv[1]), Path(sys.argv[2])
SAIDA = RAIZ / "saida"

COLUNAS_LANCAMENTOS = {"lote", "documento", "seq", "data", "historico", "valor", "tipo", "centro_custo"}
COLUNAS_DEPARA = {"historico", "tipo", "conta", "vigencia_inicio"}


def ler_texto(texto, colunas, nome):
    leitor = csv.DictReader(io.StringIO(texto.lstrip("\ufeff")), delimiter=";")
    faltando = colunas - set(leitor.fieldnames or [])
    if faltando:
        raise ValueError(f"{nome}: faltam as colunas {', '.join(sorted(faltando))}.")
    linhas = [
        {chave: valor.strip() if isinstance(valor, str) else valor for chave, valor in linha.items() if chave is not None}
        for linha in leitor
    ]
    if not linhas:
        raise ValueError(f"{nome}: arquivo vazio.")
    return linhas


def ler(caminho):
    with open(caminho, encoding="utf-8-sig") as arquivo:
        return list(csv.DictReader(arquivo, delimiter=";"))


def competencia_das_linhas(linhas):
    meses = set()
    for numero, linha in enumerate(linhas, 2):
        try:
            dia = date.fromisoformat(linha["data"])
        except (ValueError, TypeError, KeyError):
            raise ValueError(f"Lançamentos: data inválida na linha {numero}.") from None
        meses.add(dia.replace(day=1))
    if len(meses) != 1:
        raise ValueError("Lançamentos: o arquivo precisa conter uma única competência mensal.")
    return meses.pop()


def construir_mapa(linhas_depara, competencia):
    mapa = {}
    for numero, linha in enumerate(linhas_depara, 2):
        if not all((linha.get(c) or "").strip() for c in COLUNAS_DEPARA):
            raise ValueError(f"De-para: campo obrigatório vazio na linha {numero}.")
        if linha["tipo"] not in {"D", "C"}:
            raise ValueError(f"De-para: tipo inválido na linha {numero}.")
        try:
            inicio = date.fromisoformat(linha["vigencia_inicio"])
        except (ValueError, TypeError, KeyError):
            raise ValueError(f"De-para: vigência inválida na linha {numero}.") from None
        if inicio <= competencia:
            chave = (linha["historico"].strip(), linha["tipo"].strip())
            anterior = mapa.get(chave)
            if anterior is None or inicio >= anterior[0]:
                mapa[chave] = (inicio, linha["conta"].strip())
    return {chave: conta for chave, (_, conta) in mapa.items()}


def carregar_de_para(competencia):
    return construir_mapa(ler(DEPARA), competencia)


def chave(linha):
    bruto = f"{linha['lote']}|ERP|{linha['documento']}|{linha['seq']}"
    return hashlib.sha1(bruto.encode("utf-8")).hexdigest()[:12]


def validar(linhas, mapa):
    erros = []
    por_lote = defaultdict(lambda: [Decimal(0), Decimal(0)])
    chaves = {}

    for numero, linha in enumerate(linhas, 2):
        tipo = (linha.get("tipo") or "").strip()
        if tipo not in {"D", "C"}:
            erros.append(f"linha {numero}: tipo precisa ser D ou C.")
        try:
            valor = Decimal((linha.get("valor") or "").strip().replace(",", "."))
            if not valor.is_finite() or valor <= 0:
                raise InvalidOperation()
            if valor.quantize(Decimal("0.01")) != valor:
                erros.append(f"linha {numero}: valor precisa ter no máximo duas casas decimais.")
        except (InvalidOperation, ValueError):
            erros.append(f"linha {numero}: valor inválido ou não positivo.")
            valor = None

        if not all((linha.get(c) or "").strip() for c in COLUNAS_LANCAMENTOS):
            erros.append(f"linha {numero}: há campo obrigatório vazio.")

        identificador = chave(linha)
        assinatura = tuple((linha.get(c) or "").strip() for c in sorted(COLUNAS_LANCAMENTOS))
        if identificador in chaves and chaves[identificador] != assinatura:
            erros.append(f"linha {numero}: chave de origem repetida com dados diferentes.")
        chaves[identificador] = assinatura

        if valor is not None and tipo in {"D", "C"} and linha.get("lote"):
            por_lote[linha["lote"]][0 if tipo == "D" else 1] += valor

        if (linha.get("historico"), tipo) not in mapa:
            erros.append(
                f"doc {linha.get('documento')} seq {linha.get('seq')}: "
                f"sem de-para para '{linha.get('historico')}' ({tipo})."
            )

    for lote, (debito, credito) in sorted(por_lote.items()):
        if debito != credito:
            erros.append(
                f"lote {lote}: partida dobrada não fecha — "
                f"débito {debito} x crédito {credito} (dif. {debito - credito})."
            )
    return erros


def gerar_texto(linhas, mapa):
    buffer = io.StringIO(newline="")
    escritor = csv.writer(buffer, delimiter=";", lineterminator="\r\n")
    escritor.writerow(["chave", "data", "conta", "tipo", "valor", "historico", "cc"])
    vistos = set()
    for linha in linhas:
        identificador = chave(linha)
        if identificador in vistos:
            continue
        vistos.add(identificador)
        escritor.writerow([
            identificador,
            linha["data"].replace("-", ""),
            mapa[(linha["historico"], linha["tipo"])],
            linha["tipo"],
            f"{Decimal(linha['valor'].replace(',', '.')):.2f}".replace(".", ","),
            linha["historico"],
            linha["centro_custo"],
        ])
    return buffer.getvalue()


def processar(lancamentos_texto, depara_texto):
    linhas = ler_texto(lancamentos_texto, COLUNAS_LANCAMENTOS, "Lançamentos")
    linhas_depara = ler_texto(depara_texto, COLUNAS_DEPARA, "De-para")
    competencia = competencia_das_linhas(linhas)
    mapa = construir_mapa(linhas_depara, competencia)
    erros = validar(linhas, mapa)
    if erros:
        return {"competencia": competencia, "total": len(linhas), "erros": erros, "csv": None}
    return {"competencia": competencia, "total": len(linhas), "erros": [], "csv": gerar_texto(linhas, mapa)}


def main():
    try:
        resultado = processar(ENTRADA.read_text(encoding="utf-8-sig"), DEPARA.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError) as erro:
        print(f"VALIDAÇÃO FALHOU — {erro}")
        return 1

    competencia = resultado["competencia"]
    print(f"lidos {resultado['total']} lançamentos · competência {competencia:%m/%Y}\n")
    destino = SAIDA / f"contabil_{competencia:%Y%m}.csv"
    if resultado["erros"]:
        print(f"VALIDAÇÃO FALHOU — {len(resultado['erros'])} problema(s), nada foi gerado:\n")
        for erro in resultado["erros"]:
            print(f"  · {erro}")
        if destino.exists():
            arquivo = SAIDA / "arquivados"
            arquivo.mkdir(parents=True, exist_ok=True)
            novo_nome = arquivo / f"{destino.stem}_{datetime.now():%Y%m%d_%H%M%S_%f}.csv"
            destino.replace(novo_nome)
            print(f"\nExportação anterior movida para {novo_nome.relative_to(RAIZ)}.")
        print("\nCorrija na origem e rode de novo.")
        return 1

    SAIDA.mkdir(exist_ok=True)
    destino.write_text(resultado["csv"], encoding="utf-8", newline="")
    quantidade = len(resultado["csv"].splitlines()) - 1
    print(f"OK — {quantidade} linhas em {destino.relative_to(RAIZ)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
