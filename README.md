# SHS Review Quest

A self-paced multiple-choice reviewer for senior high school. Teachers create quizzes, mark the correct answers, add optional explanations, and publish a student link. Students answer one question at a time and see feedback after submitting. The final review lists every question, the student's answer and, on missed questions, the correct answer in a separate highlighted box.

## Run locally on Windows

1. Install Node.js 22 or newer. Open this folder in VS Code and select Terminal → New Terminal.
2. Run `Copy-Item .env.example .env` in PowerShell.
3. Open `.env` in VS Code and replace the example with a unique teacher password of at least 12 characters. Keep it private.
4. Run `npm.cmd start` and open <http://127.0.0.1:3000>.
5. Open **Teacher area**, sign in, and choose **Create quiz**. Enter the question, 2–4 options, and the correct answer. Choose **Publish quiz** to generate the student link. Open the link in another browser window to try the student experience. Saving a published quiz as a draft pauses access for new attempts.

## Share online

GitHub stores the source. This version requires a running Node.js server. GitHub Pages alone cannot handle teacher login, saved quizzes, or answer checking. A localhost link works only on the computer running the server.

Use a Node host with HTTPS, a single running instance, and a persistent disk. Set `HOST=0.0.0.0`, `COOKIE_SECURE=1`, `TEACHER_PASSWORD`, and `DATA_DIR` (a directory on the persistent disk) in the host's environment. Start with `npm start`. Sign in from the hosted URL and copy the student link there.

The app has one shared teacher password per installation. Teacher sessions and anonymous student attempts are held in memory and reset when the server restarts. Quiz drafts and published quizzes are saved to disk. The app does not collect student names or send results to teachers. The answer key is available in the teacher area, and students receive the correct answer for each question after they submit it. Keep `.env` and stored quiz data out of GitHub.

## Install the app on a phone

After deploying to an HTTPS host, open the hosted site or a student quiz link on your phone.

- **iPhone:** Open in Safari, tap **Share → Add to Home Screen**, turn on **Open as Web App** if shown, then tap **Add**.
- **Android:** Open in Chrome, tap the three-dot menu, and choose **Install app** or **Add to Home screen** if offered.

Students can also play directly from a teacher's link. The home-screen icon opens the main page. Keep the teacher's link to reopen a specific quiz. Quizzes and teacher tools require a network connection to the server.
