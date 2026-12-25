"""Valida os relatórios e o recorte publicado sem rede nem leitor de PDF."""

import json
import unittest
from collections import Counter

from tools.station_flow import build


def metro_csv():
    lines = [
        ";".join(f"LINHA {line}-COR - NOV/2026 (MIL);;" for line in (1, 2, 3, 15)),
        ";".join(["DIA; XYZ ;TOTAL"] * 4),
        *[";".join([f"{day};1,2;1,2"] * 4) for day in range(1, 31)],
        ";".join(["Total;36,0;36,0"] * 4),
    ]
    return "\n".join(lines).encode("cp1252")


CPTM_TEXT = (
    "Outubro/26 (dias 1 a 31)\n"
    + (
        "Grat. S.B.E. Pagantes Metrô-V4-VM (*) Não Tarifados Total Entradas Total\n"
        "Estação A 25 462 512 1 1.000 500\n"
        "Totais do Serviço 25 462 512 1 1.000 500\n"
    )
    * 4
)


class StationFlowTest(unittest.TestCase):
    def test_metro_month_total_is_in_thousands(self):
        self.assertEqual(build.metro_totals(metro_csv())[15, "XYZ"], 36_000)
        for csv in [
            metro_csv().replace(b"NOV/", b"OUT/"),
            metro_csv().replace(b"30;", b"29;"),
            metro_csv().replace(b"36,0;", b"33,0;"),
            metro_csv().replace(b"36,0;", b";"),
        ]:
            with self.assertRaises(ValueError):
                build.metro_totals(csv)

    def test_cptm_uses_total_entries_instead_of_boardings(self):
        self.assertEqual(build.cptm_totals(CPTM_TEXT)[12, "Estação A"], 1_000)
        for text in [
            CPTM_TEXT.replace("dias 1 a 31", "dias 1 a 30"),
            CPTM_TEXT.replace("1.000", "1.020", 1),
            CPTM_TEXT.replace("Totais do Serviço", "", 1),
        ]:
            with self.assertRaises(ValueError):
                build.cptm_totals(text)

    def test_exact_match_for_geosampa_and_no_duplicate_coordinates(self):
        header = "cd_identificador_linha,tx_situacao_metro_trem,nm_estacao_metro_trem,ge_ponto\n"
        row = "1,OPERANDO,Luz,POINT (-46.64 -23.53)\n"
        data = header + row * 2 + row.replace("OPERANDO", "PROJETADA")
        self.assertEqual(
            build.positions(data.encode(), (1,)), {(1, "LUZ"): (-23.53, -46.64)}
        )
        with self.assertRaises(ValueError):
            build.positions((data + row.replace("-46.64", "-46.60")).encode(), (1,))

    def test_operator_month_and_geographic_scope(self):
        data = json.loads(build.OUTPUT.read_text(encoding="utf-8"))
        records = data["stations"]
        self.assertEqual(
            Counter(r["operator"] for r in records), {"Metrô": 62, "CPTM": 18}
        )
        self.assertEqual(len(records), data["meta"]["count"])
        self.assertEqual(set(data["meta"]["sha256"]), set(build.SOURCES))
        self.assertEqual(data["meta"]["months"], build.MONTHS)
        for station in records:
            self.assertEqual(station["month"], build.MONTHS[station["operator"]])
            self.assertTrue(-24 < station["lat"] < -23.3)
            self.assertTrue(-46.9 < station["lng"] < -46.3)
            self.assertGreater(station["daily"], 0)

        by_key = {(r["operator"], r["name"]): r for r in records}
        self.assertEqual(len(records), len(by_key))
        self.assertNotIn(("CPTM", "Mauá"), by_key)
        # Entradas acumuladas nas linhas da mesma estação, antes de arredondar.
        self.assertEqual(
            by_key["Metrô", "Sé"]["daily"], round((366_800 + 523_800) / 30)
        )
        self.assertEqual(
            by_key["CPTM", "Palmeiras-Barra Funda"]["daily"],
            round((4_752_578 + 1_393_236) / 31),
        )
        self.assertEqual(
            by_key["Metrô", "Palmeiras-Barra Funda"]["daily"], round(3_716_000 / 30)
        )
        self.assertEqual(by_key["Metrô", "Vila Prudente"]["lines"], [2, 15])
        self.assertEqual(by_key["CPTM", "Guaianases"]["daily"], 63_576)
