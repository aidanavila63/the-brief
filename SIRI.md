# The Brief with Siri

Siri runs any Shortcut by its name. Each Shortcut below sends one request to the app's server, so they work from the iPhone, the Apple Watch, CarPlay and AirPods.

**No setup at all:** "Hey Siri, send an email to aidanavila63+brief@gmail.com" — whatever you dictate becomes a task within the hour (Forward to Brief).

## The part every Shortcut shares

In the **Shortcuts** app → **+** → add the action **Get Contents of URL**, then tap **Show More**:

- **URL:** `https://the-database-aidan-avila.vercel.app/api/notion`
- **Method:** POST
- **Headers:** add one — Key `x-passcode`, Value: your app passcode
- **Request Body:** JSON, with the fields listed for each Shortcut below (all of type Text)

Name the Shortcut exactly what you want to say to Siri. Your passcode stays inside the Shortcut on your phone.

## 1. "Brief me" — Siri reads your day

1. **Get Contents of URL** — JSON field `action` = `speak`
2. **Get Dictionary Value** — Get **Value** for key `text` in *Contents of URL*
3. **Speak Text** — *Dictionary Value*

Success: Siri says something like "Next: 9:50 am Meeting at Theo. 2 emails need you: Relief list; Quest 2 training. 3 open tasks."

## 2. "Add to Brief" — a task by voice

1. **Dictate Text**
2. **Get Contents of URL** — fields `action` = `addTask`, `name` = *Dictated Text*, `source` = `Shortcut`
3. **Show Result** — `Added`

## 3. "Log habit" — tick a habit by voice

1. **Dictate Text** (say "water", "stretch" — part of the name is enough)
2. **Get Contents of URL** — fields `action` = `logHabitByName`, `name` = *Dictated Text*
3. **Get Dictionary Value** — key `habit` → **Speak Text** "Logged" *Dictionary Value*

If two habits match what you said, nothing is ticked and the result says which ones matched.

## 4. "Note to Brief" — a line in today's note

1. **Dictate Text**
2. **Get Contents of URL** — fields `action` = `appendNote`, `text` = *Dictated Text*

Each line is added with the time; nothing already in the note is replaced.

## Optional

- **Home Screen widget:** a Shortcut with `action` = `summary` returns `next`, `mustKnow`, `openTasks`, `habitsLeft` and `payday` — show them with **Show Result**, and add the Shortcut as a widget.
- **Apple Reminders → tasks:** `action` = `syncReminders`, `reminders` = a list of `{ "title", "due" }`. Add-only; finished reminders are never closed in the app.

## If Siri says something went wrong

- "wrong passcode" — the header value doesn't match the app passcode.
- "too many wrong passcodes" — wait 15 minutes.
- Nothing happens — run the Shortcut by tapping it once; iPhone asks once to allow it to talk to the app's address.
