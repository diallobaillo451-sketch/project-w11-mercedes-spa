"""Fit W11's small, offline race models. Python 3, pandas 2.2, scikit-learn 1.8.
Run: python tools/train_race.py path/to/championship.zip path/to/strategy.zip
Sources (archives are inputs, never needed by the game):
https://www.kaggle.com/datasets/rohanrao/formula-1-world-championship-1950-2020 (through 2024)
https://www.kaggle.com/datasets/abdurrahmanhakanacar/formula-1-2024-2025-laps-strategy-and-telemetry
"""
import argparse
import json
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss, log_loss, roc_auc_score

OUTPUT = Path(__file__).resolve().parents[1] / "src/race/raceWeights.json"
VENUES = dict(spa="spa", monza="monza", catalunya="barcelona", sepang="sepang",
              silverstone="silverstone", marina_bay="marina", red_bull_ring="redbull",
              bahrain="bahrain", hungaroring="hungaroring", interlagos="interlagos",
              imola="imola", albert_park="albertpark", nurburgring="nurburgring",
              shanghai="shanghai", yas_marina="yas", villeneuve="montreal")


def duel(archive):
    # At finish line t, will today's trailing driver cross ahead at t+1?
    with ZipFile(archive) as z:
        def read(name):
            with z.open(name + ".csv") as f:
                return pd.read_csv(f)
        races = read("races").merge(read("circuits")[["circuitId", "circuitRef"]], on="circuitId")
        keys = ["raceId", "driverId", "lap"]
        service = read("pit_stops")[keys].drop_duplicates()
        a = read("lap_times").merge(races[["raceId", "year", "circuitRef"]], on="raceId")
    a = a[a.year.between(2011, 2024)].merge(service.assign(pit=1), on=keys, how="left")
    a = a.sort_values(keys).reset_index(drop=True)
    assert not a.duplicated(keys).any()
    a["seconds"] = a.milliseconds / 1000
    a["stop"] = a.lap.where(a.pit.eq(1))
    by_car = a.groupby(keys[:2])
    a["elapsed"] = by_car.seconds.cumsum().where(by_car.cumcount() + 1 == a.lap)
    a["age"] = a.lap - by_car.stop.ffill().fillna(0)
    # Next lap data serves only to establish/censor outcomes. Exclude pit
    # cycles, retirements and anomalous laps, including most neutralisations.
    a["normal"] = (a.seconds / a.groupby(["raceId", "lap"]).seconds.transform("median")).between(.9, 1.10)
    a["next_pos"] = by_car.position.shift(-1)
    a["valid"] = ((a.age.gt(1) | a.lap.eq(1)) & a.normal & by_car.normal.shift(-1).eq(True)
                  & by_car.lap.shift(-1).eq(a.lap + 1) & by_car.pit.shift(-1).isna()
                  & a.pit.isna() & a.next_pos.notna())
    a = a.sort_values(["raceId", "lap", "position"])
    timing = a.groupby(["raceId", "lap"])
    a["gap"] = timing.elapsed.diff()
    front = timing[["position", "seconds", "gap", "next_pos", "age", "valid"]].shift(1)
    keep = (front.position.eq(a.position - 1) & a.gap.between(.03, 2.5) & a.valid & front.valid.eq(True))
    a, front = a[keep], front[keep]
    x = pd.DataFrame(dict(gap=a.gap, close=(1 - a.gap).clip(lower=0),
                          pace=(front.seconds - a.seconds).clip(-2, 2).where(a.lap > 1, 0),
                          fresher=((front.age - a.age) / 10).clip(-2, 2),
                          train=front.gap.between(0, 1), opening=a.lap.eq(1)))
    # Regularised offsets relative to circuits without a dedicated term.
    for ref, venue in VENUES.items():
        x[venue] = a.circuitRef.eq(ref)
    result = fit("duel", x, a.next_pos < front.next_pos, a.year, 2023, ["gap", "close"])
    result["venues"] = {name: result.pop(name) for name in VENUES.values()}
    return result


def service(archive):
    a = pd.read_csv(archive)
    keys = ["season", "round_number", "driver_number", "lap_number"]
    a = a[a.season.isin([2024, 2025]) & a.session_type.eq("Race")].sort_values(keys)
    assert not a.duplicated(keys).any()
    # Freeze nominal GP lengths before the test year. No final distance or
    # remaining stint length from the race being predicted enters the inputs.
    lengths = a[a.season.eq(2024)].groupby("circuit_name").lap_number.max()
    a["distance"] = a.circuit_name.map(lengths)
    group = a.groupby(keys[:3])
    # At end of t, a stop at end of t+1 produces an out-lap at t+2.
    # A stop already underway at t is not a negative example.
    label = group.is_pit_out_lap.shift(-2).eq(True)
    dry = ["SOFT", "MEDIUM", "HARD"]
    keep = (a.tyre_age_reliable.eq(True) & a.tyre_age.ge(0) & a.stint_number.ge(1)
            & a.tyre_compound.isin(dry) & a.track_status.eq("TRACK_CLEAR") & a.rainfall.eq(0)
            & ~a.is_pit_out_lap & a.lap_number.le(a.distance - 3)
            & group.lap_number.shift(-2).eq(a.lap_number + 2)
            & group.is_pit_out_lap.shift(-1).eq(False) & group.track_status.shift(-1).eq("TRACK_CLEAR")
            & group.tyre_compound.shift(-2).isin(dry))
    a = a[keep]
    age = ((a.tyre_age + 1) / a.distance).clip(0, 1)
    progress = a.lap_number / a.distance
    first = a.stint_number.eq(1)
    soft, hard = a.tyre_compound.eq("SOFT"), a.tyre_compound.eq("HARD")
    x = pd.DataFrame(dict(age=age, age2=age**2, progress=progress, progress2=progress**2,
                          soft=soft, hard=hard, first=first, firstProgress=first * progress,
                          softAge=age * soft, hardAge=age * hard))
    return fit("service", x, label[keep], a.season, 2025, ["age", "age2"])


def fit(name, frame, label, years, cutoff, baseline):
    frame = frame.astype(float)
    train = years < cutoff
    assert frame.index.equals(label.index) and frame.index.equals(years.index)
    assert np.isfinite(frame.values).all() and len(set(years[~train])) > 0
    truth = label[~train]
    print(name, "train", int(train.sum()), "test", len(truth), "positives", int(truth.sum()))
    for cols in (baseline, list(frame.columns)):
        model = LogisticRegression(C=.5, max_iter=500, tol=1e-8)
        model.fit(frame.loc[train, cols], label[train])
        p = model.predict_proba(frame.loc[~train, cols])[:, 1]
        print("baseline" if cols == baseline else "full", dict(
            auc=round(roc_auc_score(truth, p), 5), ap=round(average_precision_score(truth, p), 5),
            brier=round(brier_score_loss(truth, p), 6), logloss=round(log_loss(truth, p), 6)))
    return dict(years=[int(years.min()), cutoff - 1], bias=round(float(model.intercept_[0]), 8),
                **dict(zip(frame.columns, model.coef_[0].round(8).tolist())))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("championship")
    parser.add_argument("strategy")
    parser.add_argument("--out", type=Path, default=OUTPUT)
    args = parser.parse_args()
    weights = dict(duel=duel(args.championship), service=service(args.strategy))
    args.out.write_text(json.dumps(weights, indent=2, allow_nan=False) + "\n")
