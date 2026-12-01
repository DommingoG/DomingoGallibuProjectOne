"use strict";
const app = document.querySelector("#app");
const params = new URLSearchParams(location.search);

function element(tag, content, className) {
  const node = document.createElement(tag);
  if (content) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function button(label, action, className) {
  const node = element("button", label, className);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}

function page(title) {
  const heading = element("h1", title);
  heading.tabIndex = -1;
  app.replaceChildren(heading);
  heading.focus();
}

function status(parent = app) {
  const message = element("p", "", "status");
  message.setAttribute("role", "status");
  parent.append(message);
  return message;
}

async function api(route, body) {
  const response = await fetch("/api/" + route, body === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function field(parent, labelText, kind, value, settings = {}) {
  const label = element("label", labelText);
  const input = element(kind === "textarea" ? "textarea" : "input");
  if (kind !== "textarea") input.type = kind;
  input.value = value;
  Object.assign(input, settings);
  label.append(input);
  parent.append(label);
  return input;
}

function login() {
  page("Teacher sign-in");
  const form = element("form");
  const password = field(form, "Teacher password", "password", "", {
    required: true, autocomplete: "current-password"
  });
  const submit = element("button", "Sign in");
  form.append(submit);
  const message = status(form);
  app.append(form);
  form.onsubmit = async event => {
    event.preventDefault();
    submit.disabled = true;
    message.textContent = "";
    try {
      await api("login", { password: password.value });
      await dashboard();
    } catch (error) {
      message.textContent = error.message;
      submit.disabled = false;
    }
  };
}

async function dashboard() {
  const { quizzes } = await api("teacher/quizzes");
  page("Your review quizzes");
  const message = status();
  const actions = element("div", "", "row");
  actions.append(
    button("Create quiz", () => editor({ title: "", published: false, questions: [] })),
    button("Sign out", async () => {
      try {
        await api("teacher/logout", {});
        login();
      } catch (error) {
        message.textContent = error.message;
      }
    }, "secondary")
  );
  app.append(actions);
  if (quizzes.length === 0) app.append(element("p", "Create a quiz to add your first questionnaire."));
  for (const quiz of quizzes) {
    const row = element("section", "", "review");
    row.append(element("h2", quiz.title), element("p", quiz.published ? "Published" : "Draft"));
    row.append(button("Edit quiz", () => editor(quiz), "secondary"));
    if (quiz.published) {
      const url = new URL("/", location.origin);
      url.searchParams.set("quiz", quiz.id);
      const link = field(row, "Student review link", "url", url.href, { readOnly: true });
      row.append(button("Copy student link", async () => {
        try {
          await navigator.clipboard.writeText(link.value);
          message.textContent = "Student link copied.";
        } catch {
          link.select();
          message.textContent = "Press Ctrl+C to copy the selected link.";
        }
      }, "secondary"));
    }
    app.append(row);
  }
}

function editor(quiz) {
  page(quiz.id ? "Edit review quiz" : "Create review quiz");
  const form = element("form");
  const title = field(form, "Quiz title", "text", quiz.title, { required: true, maxLength: 120 });
  const list = element("div");
  form.append(list);
  const fields = [];
  function addQuestion(question = { prompt: "", options: ["", ""], correct: 0, explanation: "" }) {
    const group = element("fieldset");
    const legend = element("legend");
    const radioGroup = "correct-" + Math.random().toString(36).slice(2);
    group.append(legend);
    const prompt = field(group, "Question", "textarea", question.prompt, { required: true, maxLength: 1000 });
    group.append(element("p", "Enter 2–4 options and select the radio button beside the correct answer."));
    const options = Array.from({ length: 4 }, (_, index) => {
      const row = element("div", "", "row");
      const radio = field(row, "Mark option " + (index + 1) + " correct", "radio", String(index), {
        name: radioGroup, checked: index === question.correct
      });
      const option = field(row, "Option " + (index + 1), "text", question.options[index] || "", {
        required: index < 2, maxLength: 500
      });
      group.append(row);
      return { option, radio };
    });
    const explanation = field(group, "Explanation (optional)", "textarea", question.explanation, { maxLength: 1000 });
    const entry = { group, legend, prompt, options, explanation };
    fields.push(entry);
    group.append(button("Remove question", () => {
      if (fields.length === 1) return;
      fields.splice(fields.indexOf(entry), 1);
      group.remove();
      renumber();
    }, "secondary"));
    list.append(group);
    renumber();
  }
  function renumber() {
    fields.forEach(({ legend, group }, index) => {
      legend.textContent = "Question " + (index + 1);
      group.querySelector("button").disabled = fields.length === 1;
    });
  }
  if (quiz.questions.length) quiz.questions.forEach(addQuestion);
  else addQuestion();
  form.append(button("Add question", () => {
    if (fields.length < 100) addQuestion();
    else message.textContent = "A quiz can have up to 100 questions.";
  }, "secondary"));
  const actions = element("div", "", "row");
  for (const [label, action] of [["Save draft", "draft"], ["Publish quiz", "publish"]]) {
    const submit = element("button", label, action === "draft" ? "secondary" : "");
    submit.value = action;
    actions.append(submit);
  }
  const back = element("a", "Back to quizzes");
  back.href = "/?teacher=1";
  actions.append(back);
  form.append(actions);
  const message = status(form);
  app.append(form);
  form.onsubmit = async event => {
    event.preventDefault();
    message.textContent = "";
    const questions = fields.map(({ prompt, options, explanation }) => {
      const selected = options.findIndex(({ radio }) => radio.checked);
      const filled = options.filter(({ option }) => option.value.trim());
      return {
        prompt: prompt.value,
        options: filled.map(({ option }) => option.value),
        correct: filled.indexOf(options[selected]),
        explanation: explanation.value
      };
    });
    const submits = actions.querySelectorAll("button");
    submits.forEach(node => { node.disabled = true; });
    try {
      await api("teacher/quizzes", {
        id: quiz.id, title: title.value, questions, published: event.submitter?.value === "publish"
      });
      await dashboard();
    } catch (error) {
      message.textContent = error.message;
      submits.forEach(node => { node.disabled = false; });
    }
  };
}

function studentStart(quizId) {
  page("Ready to review?");
  app.append(element("p", "Answer one question at a time. After each answer, you’ll see how you did."));
  const start = button("Start review", async () => {
    start.disabled = true;
    message.textContent = "";
    try {
      const { id, title, question } = await api("student/start", { id: quizId });
      play(id, title, question, quizId);
    } catch (error) {
      message.textContent = error.message;
      start.disabled = false;
    }
  });
  app.append(start);
  const message = status();
}

function play(id, title, question, quizId) {
  page(title);
  app.append(element("p", "Question " + (question.index + 1) + " of " + question.total));
  const progress = element("progress");
  progress.max = question.total;
  progress.value = question.index;
  progress.setAttribute("aria-label", "Questions answered");
  const prompt = element("h2", question.prompt);
  prompt.tabIndex = -1;
  app.append(progress, prompt);
  const choices = element("div");
  const feedback = element("div");
  feedback.setAttribute("aria-live", "polite");
  app.append(choices, feedback);
  const buttons = question.options.map((option, choice) => {
    const node = button(option, async () => {
      buttons.forEach(item => { item.disabled = true; });
      feedback.replaceChildren();
      try {
        const reply = await api("student/answer", { id, index: question.index, choice });
        const answer = reply.feedback;
        progress.value = question.index + 1;
        feedback.append(element("p", answer.isCorrect ? "Correct!" : "Incorrect. Your answer: " + answer.selected,
          "answer " + (answer.isCorrect ? "correct" : "incorrect")));
        const correct = element("p", "Correct answer: " + answer.correctAnswer, "answer correct");
        feedback.append(correct);
        if (answer.explanation) feedback.append(element("p", answer.explanation));
        const next = button(reply.review ? "See full review" : "Next question", () => {
          if (reply.review) results(reply.review, quizId);
          else play(id, title, reply.next, quizId);
        });
        feedback.append(next);
        next.focus();
      } catch (error) {
        feedback.append(element("p", error.message, "status"));
        buttons.forEach(item => { item.disabled = false; });
      }
    }, "choice");
    choices.append(node);
    return node;
  });
  prompt.focus();
}

function results(review, quizId) {
  page("Your full review");
  const correct = review.filter(answer => answer.isCorrect).length;
  app.append(element("p", correct + " of " + review.length + " correct · " + (correct * 100) + " points"));
  review.forEach((answer, index) => {
    const section = element("section", "", "review");
    section.append(
      element("h2", (index + 1) + ". " + answer.prompt),
      element("p", (answer.isCorrect ? "Correct" : "Incorrect") + " · Your answer: " + answer.selected,
        "answer " + (answer.isCorrect ? "correct" : "incorrect"))
    );
    if (!answer.isCorrect) {
      const correction = element("p", "", "answer correct");
      correction.append(element("strong", "Correct answer: " + answer.correctAnswer));
      section.append(correction);
    }
    if (answer.explanation) section.append(element("p", answer.explanation));
    app.append(section);
  });
  const actions = element("div", "", "row");
  actions.append(button("Play again", () => studentStart(quizId)));
  app.append(actions);
}

async function main() {
  if (params.has("quiz")) return studentStart(params.get("quiz"));
  if (params.has("teacher")) {
    const session = await api("session");
    return session.teacher ? dashboard() : login();
  }
  page("Review at your own pace");
  app.append(element("p", "Students, open the review link from your teacher."));
  const link = element("a", "Teacher sign-in");
  link.href = "/?teacher=1";
  app.append(link);
}

main().catch(error => {
  page("Couldn’t open Review Quest");
  app.append(element("p", error.message, "status"));
});
