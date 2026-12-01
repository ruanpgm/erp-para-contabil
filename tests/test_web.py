import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from app import app


class AccountingDemoTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.valid = self.client.get("/api/examples/valid").json()
        self.invalid = self.client.get("/api/examples/invalid").json()

    def test_home_and_examples(self):
        self.assertEqual(self.client.get("/").status_code, 200)
        self.assertIn("Do ERP para o contábil", self.client.get("/").text)
        self.assertIn("lote;documento", self.valid["lancamentos"])

    def test_valid_export(self):
        result = self.client.post("/api/process", json=self.valid).json()
        self.assertTrue(result["valid"])
        self.assertEqual(result["total"], 14)
        self.assertEqual(result["filename"], "contabil_202608.csv")
        self.assertEqual(len(result["csv"].splitlines()), 15)

    def test_september_demo_transforms_a_distinct_erp_lot(self):
        september = self.client.get("/api/examples/valid_sep").json()
        result = self.client.post("/api/process", json=september).json()
        self.assertTrue(result["valid"])
        self.assertEqual(result["total"], 4)
        self.assertEqual(result["filename"], "contabil_202609.csv")
        self.assertIn("20260903;3.1.01.001;C;18750,00", result["csv"])
        self.assertTrue(september["lancamentos"].startswith("lote;documento;seq;"))
        self.assertTrue(result["csv"].startswith("chave;data;conta;"))

    def test_invalid_export_has_no_csv(self):
        result = self.client.post("/api/process", json=self.invalid).json()
        self.assertFalse(result["valid"])
        self.assertEqual(len(result["errors"]), 3)
        self.assertIsNone(result["csv"])

    def test_competence_is_from_data(self):
        inputs = self.valid.copy()
        inputs["lancamentos"] = inputs["lancamentos"].replace("2026-08", "2026-09")
        result = self.client.post("/api/process", json=inputs).json()
        self.assertTrue(result["valid"])
        self.assertEqual(result["filename"], "contabil_202609.csv")

    def test_mixed_months_are_rejected(self):
        inputs = self.valid.copy()
        inputs["lancamentos"] = inputs["lancamentos"].replace("2026-08-03", "2026-09-03", 1)
        result = self.client.post("/api/process", json=inputs).json()
        self.assertFalse(result["valid"])
        self.assertIn("única competência", result["errors"][0])

    def test_missing_column_is_rejected(self):
        inputs = self.valid.copy()
        inputs["lancamentos"] = inputs["lancamentos"].replace(";centro_custo", ";centro_x")
        result = self.client.post("/api/process", json=inputs).json()
        self.assertFalse(result["valid"])
        self.assertIn("centro_custo", result["errors"][0])

    def test_bad_type_and_amount_are_rejected(self):
        inputs = self.valid.copy()
        inputs["lancamentos"] = inputs["lancamentos"].replace(";15400.00;C;", ";-15400.00;X;", 1)
        result = self.client.post("/api/process", json=inputs).json()
        self.assertFalse(result["valid"])
        self.assertTrue(any("tipo precisa" in error for error in result["errors"]))
        self.assertTrue(any("valor inválido" in error for error in result["errors"]))

    def test_incomplete_depara_is_rejected_without_server_error(self):
        inputs = self.valid.copy()
        inputs["depara"] = inputs["depara"].replace(";3.1.01.001;", ";;", 1)
        response = self.client.post("/api/process", json=inputs)
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()["valid"])

    def test_three_decimal_places_are_rejected(self):
        inputs = self.valid.copy()
        inputs["lancamentos"] = inputs["lancamentos"].replace("15400.00", "15400.001", 1)
        response = self.client.post("/api/process", json=inputs)
        self.assertEqual(response.status_code, 200)
        self.assertTrue(any("duas casas" in error for error in response.json()["errors"]))


if __name__ == "__main__":
    unittest.main()
