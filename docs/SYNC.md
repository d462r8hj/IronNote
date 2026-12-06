# Sync guide

Ironnote saves every change on your computer first. Sync copies it somewhere you control — automatically, after every change, once a minute and whenever the window regains focus. There is never a manual export step.

## 1. Sync folder (easiest)

*Settings → Sync folder → Choose a sync folder.*

Ironnote writes these files into the folder:

| File | Contents |
| --- | --- |
| `ironnote.json` | The whole notebook (exercises, workouts, templates, folders, measurements, shared settings). Used to merge between machines. |
| `workouts.csv` | One row per completed set: `Date, Workout Name, Duration, Exercise Name, Set Order, Weight, Weight Unit, Reps, Distance, Seconds, Notes, Workout Notes, RPE, Set Type, Workout Id` |
| `measurements.csv` | `Date, Measurement, Value, Unit` |
| `exercises.csv` | `Id, Name, Body Part, Category, Custom` |

Put the folder inside Syncthing, Nextcloud, Dropbox, iCloud Drive or a network share and point Ironnote on every computer at the same folder. Each record carries a change time; when two machines changed different things, both changes are kept, and for the same record the newer change wins. Deletions are kept as markers so they also reach other machines.

Weights are always stored in kilograms in the files; the app shows your preferred unit.

**Where it works:** the macOS and Linux desktop apps, and Chromium-based browsers (Chrome, Edge, Brave, Chromium). After a browser restart, click *Sync now* once to grant access to the folder again.

### Analytics on the files

```python
import pandas as pd
sets = pd.read_csv("workouts.csv", parse_dates=["Date"])
sets["e1rm"] = sets.Weight * (1 + sets.Reps / 30)
print(sets.groupby("Exercise Name").e1rm.max().sort_values())
```

```sql
-- DuckDB
SELECT "Exercise Name", max(Weight) FROM 'workouts.csv' GROUP BY 1 ORDER BY 2 DESC;
```

## 2. Your own MariaDB / MySQL

The sync service in `server/` sits next to your database:

```bash
cd server
cp .env.example .env     # set SYNC_TOKEN, DB_PASSWORD, DB_ROOT_PASSWORD
docker compose up -d
```

In Ironnote: *Settings → Your own database* → address `http://your-server:8787`, access token = `SYNC_TOKEN` → *Test connection* → *Turn on automatic sync*.

Without Docker: `cd server && npm install && SYNC_TOKEN=… DB_HOST=… DB_USER=… DB_PASSWORD=… DB_NAME=ironnote node server.mjs`. Without `DB_HOST` the service keeps the notebook in `server/data/ironnote.json`.

### Tables

- `workouts(id, name, started_at, finished_at, duration_s, note, template_id, volume_kg)`
- `workout_sets(id, workout_id, exercise_id, exercise_order, set_order, set_number, kind, weight_kg, reps, distance_km, seconds, rpe, note, performed_at)`
- `exercises(id, name, body_part, category, is_custom)`
- `measurements(id, measure, value, measured_at)`
- view `v_sets` — one row per set with workout and exercise names, estimated 1RM and volume

Example Grafana query (estimated 1RM per week for one lift):

```sql
SELECT DATE(performed_at) AS time, MAX(e1rm_kg) AS e1rm
FROM v_sets WHERE exercise = 'Squat (Barbell)' AND kind <> 'warmup'
GROUP BY 1 ORDER BY 1;
```

### Security

Use a long random `SYNC_TOKEN`. If the service is reachable from the internet, put it behind HTTPS (Caddy, Traefik, nginx) — browsers on an `https://` page will refuse to talk to a plain `http://` service on another host. The compose file only exposes MariaDB on `127.0.0.1`.

## Moving from another tracker

*Settings → Data → Import workouts CSV.* Ironnote reads per-set exports with columns such as `Date, Workout Name, Duration, Exercise Name, Set Order, Weight, Reps, Distance, Seconds, Notes, Workout Notes, RPE`, separated by commas or semicolons. Unknown exercises are created as custom exercises; `W`, `D` and `F` in *Set Order* become warm-up, drop and failure sets. Importing the same file twice does not duplicate workouts.
