"use strict";
const http = require("node:http");
const { randomUUID, createHash, timingSafeEqual } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const password = process.env.TEACHER_PASSWORD;
if (!password || password.length < 12 || password === "replace-this-password") {
  console.error("Set TEACHER_PASSWORD in .env to a password of at least 12 characters.");
  process.exit(1);
}

const digest = value => createHash("sha256").update(value).digest();
const passwordDigest = digest(password);
const day = 24 * 60 * 60 * 1000;
const sessions = new Map();
const attempts = new Map();
const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, "data"));
fs.mkdirSync(dataDir, { recursive: true });
const database = path.join(dataDir, "quizzes.json");
let quizzes = fs.existsSync(database) ? JSON.parse(fs.readFileSync(database, "utf8")) : {};
const secure = process.env.COOKIE_SECURE === "1";
const files = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
  "/manifest.webmanifest": ["manifest.webmanifest", "application/manifest+json"],
  "/icon-192.png": ["icon-192.png", "image/png"],
  "/icon-512.png": ["icon-512.png", "image/png"],
  "/apple-touch-icon.png": ["apple-touch-icon.png", "image/png"]
};

function storeQuiz(quiz) {
  const updated = { ...quizzes, [quiz.id]: quiz };
  const temporary = database + ".tmp";
  fs.writeFileSync(temporary, JSON.stringify(updated, null, 2), { mode: 0o600 });
  fs.renameSync(temporary, database);
  quizzes = updated;
}

function send(response, status, value, headers = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers
  });
  response.end(JSON.stringify(value));
}

async function readJSON(request) {
  if (request.headers["content-type"]?.split(";")[0] !== "application/json") {
    throw Object.assign(new Error("Expected JSON."), { status: 415 });
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 512_000) throw Object.assign(new Error("Request too large."), { status: 413 });
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw Object.assign(new Error("Invalid JSON."), { status: 400 });
  }
}

function sessionCookie(token, maxAge) {
  return "teacher=" + token + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + maxAge
    + (secure ? "; Secure" : "");
}

const text = (value, limit) => typeof value === "string" && value.trim().length <= limit
  ? value.trim() : "";
function validateQuiz(body) {
  const title = text(body.title, 120);
  if (!title || !Array.isArray(body.questions) || body.questions.length < 1 || body.questions.length > 100) {
    throw Object.assign(new Error("Add a title and 1–100 questions."), { status: 400 });
  }
  const questions = body.questions.map((question, index) => {
    const prompt = text(question?.prompt, 1000);
    const options = Array.isArray(question?.options)
      ? question.options.map(option => text(option, 500)) : [];
    const correct = question?.correct;
    if (!prompt || options.length < 2 || options.length > 4 || options.some(option => !option)
        || !Number.isInteger(correct) || correct < 0 || correct >= options.length) {
      throw Object.assign(new Error("Complete question " + (index + 1) + " and select its correct answer."), { status: 400 });
    }
    const explanation = text(question.explanation, 1000);
    return { prompt, options, correct, explanation };
  });
  return { title, questions };
}

function publicQuestion(attempt) {
  const index = attempt.answers.length;
  const { prompt, options } = attempt.questions[index];
  return { index, prompt, options, total: attempt.questions.length };
}

async function handle(request, response) {
  const route = new URL(request.url, "http://localhost").pathname;
  const method = request.method;
  if (method === "GET" && files[route]) {
    const [filename, mime] = files[route];
    response.writeHead(200, {
      "Content-Type": mime,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'; base-uri 'none'"
    });
    return response.end(fs.readFileSync(path.join(__dirname, "public", filename)));
  }

  const token = request.headers.cookie?.match(/(?:^|;\s*)teacher=([\w-]+)/)?.[1];
  const authorized = (sessions.get(token) || 0) > Date.now();
  if (method === "POST" && route === "/api/login") {
    const address = request.socket.remoteAddress;
    const recentFailures = loginFailures.get(address);
    if (recentFailures?.count >= 8 && recentFailures.until > Date.now()) {
      return send(response, 429, { error: "Too many tries. Try again in one minute." });
    }
    const body = await readJSON(request);
    if (typeof body.password !== "string" || !timingSafeEqual(digest(body.password), passwordDigest)) {
      const active = recentFailures && recentFailures.until > Date.now();
      loginFailures.set(address, { count: active ? recentFailures.count + 1 : 1, until: active ? recentFailures.until : Date.now() + 60_000 });
      return send(response, 401, { error: "Incorrect teacher password." });
    }
    loginFailures.delete(address);
    if (token) sessions.delete(token);
    const newToken = randomUUID();
    sessions.set(newToken, Date.now() + day);
    return send(response, 200, {}, { "Set-Cookie": sessionCookie(newToken, day / 1000) });
  }
  if (method === "GET" && route === "/api/session") return send(response, 200, { teacher: authorized });
  if (route.startsWith("/api/teacher/")) {
    if (!authorized) return send(response, 401, { error: "Sign in as a teacher first." });
    if (method === "POST" && route === "/api/teacher/logout") {
      sessions.delete(token);
      return send(response, 200, {}, { "Set-Cookie": sessionCookie("", 0) });
    }
    if (method === "GET" && route === "/api/teacher/quizzes") {
      return send(response, 200, { quizzes: Object.values(quizzes) });
    }
    if (method === "POST" && route === "/api/teacher/quizzes") {
      const body = await readJSON(request);
      if (body.id && (typeof body.id !== "string" || !Object.hasOwn(quizzes, body.id))) {
        return send(response, 404, { error: "Quiz not found." });
      }
      const quiz = { id: body.id || randomUUID(), ...validateQuiz(body), published: body.published === true };
      storeQuiz(quiz);
      return send(response, 200, quiz);
    }
  }

  if (method === "POST" && route === "/api/student/start") {
    const body = await readJSON(request);
    const quiz = typeof body.id === "string" && Object.hasOwn(quizzes, body.id) ? quizzes[body.id] : null;
    if (!quiz?.published) return send(response, 404, { error: "This review link is unavailable. Check with your teacher." });
    if (attempts.size >= 10_000) return send(response, 503, { error: "The quiz is busy. Try again later." });
    const id = randomUUID();
    const attempt = { questions: quiz.questions, answers: [], expires: Date.now() + 2 * 60 * 60 * 1000 };
    attempts.set(id, attempt);
    return send(response, 200, { id, title: quiz.title, question: publicQuestion(attempt) });
  }
  if (method === "POST" && route === "/api/student/answer") {
    const body = await readJSON(request);
    const attempt = attempts.get(body.id);
    if (!attempt || attempt.expires < Date.now()) return send(response, 404, { error: "This round has expired. Start a new round." });
    const { index, choice } = body;
    if (!Number.isInteger(index) || index < 0 || index >= attempt.questions.length || index > attempt.answers.length) {
      return send(response, 400, { error: "Answer the questions in order." });
    }
    const { prompt, options, correct, explanation } = attempt.questions[index];
    if (!Number.isInteger(choice) || choice < 0 || choice >= options.length) {
      return send(response, 400, { error: "Choose one of the answers." });
    }
    if (index === attempt.answers.length) {
      attempt.answers.push({ prompt, selected: options[choice], correctAnswer: options[correct], isCorrect: choice === correct, explanation });
    }
    const complete = attempt.answers.length === attempt.questions.length;
    return send(response, 200, {
      feedback: attempt.answers[index],
      ...(complete ? { review: attempt.answers } : { next: publicQuestion(attempt) })
    });
  }
  return send(response, 404, { error: "Page not found." });
}

const loginFailures = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [id, attempt] of attempts) if (attempt.expires <= now) attempts.delete(id);
  for (const [id, expires] of sessions) if (expires <= now) sessions.delete(id);
  for (const [id, failure] of loginFailures) if (failure.until <= now) loginFailures.delete(id);
}, 60_000).unref();

const hostname = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 3000);
http.createServer(async (request, response) => {
  try {
    await handle(request, response);
  } catch (error) {
    if (!error.status) console.error(error);
    if (!response.headersSent) send(response, error.status || 500, { error: error.status ? error.message : "Something went wrong." });
  }
}).listen(port, hostname, () => console.log("SHS Review Quest is listening on port " + port));
