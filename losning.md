# Diskusjon om løsning

In OpenAthlete, users without a GPS watch log workouts directly from their training calendar—either on the web app or in the iOS/Android mobile app. Because OpenAthlete is built around a training calendar rather than a live GPS-recording app, manual entries work by adding a session to a specific day and marking it completed. [1] (https://openathlete.org/), [2] (https://github.com/openathleteorg/openathlete)

How Employees Log an Activity Manually

1. Open the Calendar: Log in to the OpenAthlete web app or open the OpenAthlete mobile app (available on iOS and Android) and go to the Calendar / Week view. [1] (https://openathlete.org/), [2] (https://github.com/openathleteorg/openathlete)
2. Add a Session: Click the + (Add) button on the current day (or click directly on the date box on desktop).
3. Select Activity Type & Details:
   1. Choose the sport/category (e.g., Walk, Strength / Gym, Run, Cycling, or Other).
   2. Enter a title (e.g., "Lunch walk" or "Strength session").
   3. Fill in the Duration (hours/minutes) and Distance (if applicable, such as for a walk or run).
   4. Optionally add Perceived Effort (RPE) (1–10 scale) so OpenAthlete can still calculate training load without heart-rate data. [1] (https://github.com/openathleteorg/openathlete)
4. Save / Mark as Completed: Save the entry as a completed activity (rather than a future planned workout) so it registers in their activity history and flows into your leaderboard API.

Two Important Caveats for Your Leaderboard

1. Planned vs. Completed Sessions: Make sure your employee instructions specify logging a completed activity (or marking a planned session as done). Your API script should filter strictly for completed activities so employees don't accidentally inflate the leaderboard by putting planned future workouts on their calendar.
2. No Live GPS Tracking in the App: Unlike Strava or Runkeeper, the OpenAthlete mobile app does not record live GPS routes on a phone. Employees who want to track a walk using only their phone's GPS should either track it in Strava (if synced) or simply check the clock and enter the duration/distance manually afterward. [1] (https://openathlete.org/)

## Om manuell registrering i openathlete

You are right—OpenAthlete separates "Sessions" (planned training) from "Activities" (imported watch/file workouts) and does not have a "Save as completed" toggle on manual calendar entries. [1] (https://www.openathlete.org/privacy-policy)
When an employee clicks + on the calendar in the OpenAthlete app to create a workout, it is saved strictly as a Session. True Activities in OpenAthlete are only created by syncing a device (Garmin, Polar, Strava, etc.) or uploading a .FIT, .GPX, or .TCX file. [1] (https://github.com/openathleteorg/openathlete)

How This Impacts Your Leaderboard & Employees

Because OpenAthlete treats manual entries as Sessions rather than Activities, you have two practical ways to handle employees without watches:

### Option 1: Include Past "Sessions" in Your Leaderboard API Script (Lowest Friction for Employees)

* How employees log it: Employees simply tap + on the day in the OpenAthlete app, choose the sport (e.g., Walk, Strength), enter the duration/distance, and tap Create.
* How your script handles it: Instead of only querying the /activities endpoint for your leaderboard, have your script pull both:
  * Completed Activities (from synced watches/Strava).
  * Unlinked Sessions whose date is in the past or today (session_date <= today). [1] (https://www.openathlete.org/privacy-policy), [2] (https://github.com/openathleteorg/openathlete), [3] (https://docs.openathlete.org/docs/guides/ai-agents)
  * Why "Unlinked" matters: In OpenAthlete, if a user plans a session and wears a watch, they link the synced activity to that session. By querying only unlinked past sessions, your script counts manual workouts from watchless users without double-counting workouts from watch users.

### Option: Build a Simple "Log Activity" Form Inside Your Custom Portal

* If you want strict control over manual entries (and want to avoid employees accidentally adding future planned workouts that skew the numbers), put a tiny "Log Manual Workout" form directly on your Aktivitetsaksjonen web portal.
* Employees enter their sport, date, duration, and distance right next to the leaderboard—saving it straight to your own database (or pushing a lightweight generated .TCX/.FIT file via OpenAthlete's POST /activity-import/tcx API).
