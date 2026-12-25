// Derive the two learning tracks without splitting or rewriting the stored cards.
const code = /^(\d+\.\d+|P\d+|X\.\d+)(?=$|[\s｜|:：+＋、.．—-])/i;
const collator = new Intl.Collator("zh-CN", { numeric: true });
const marker = /【从这里开始[^】]*】([\s\S]+?)【复制到这里即可】/;
const separator = /^[\s｜|:：、.．—-]+/;
const practiceHeading = /^(P\d+)[｜|:：]\s*(.+)$/im;

function course(task) {
  const title = String(task.title || "").trim();
  const notes = String(task.notes || "").replace(/\r\n?/g, "\n").trim();
  const number = title.match(code)?.[1].toUpperCase() || "";
  const pair = title.match(/^(\d+\.\d+)\s*[+＋]\s*(P\d+)/i);
  const name = title.slice((pair?.[0] || number).length).replace(separator, "") || title;
  const match = notes.match(marker);
  const prompt = match ? match[1].trim() : "";
  const lecture = match ? notes.replace(marker, "").trim() : notes;
  const heading = prompt.match(practiceHeading);
  const base = { task, name, number, prompt, lecture };
  if (pair) {
    // Only extract sections from the recognized combined format. Keep unknown formats intact.
    const cut = heading && heading[1].toUpperCase() === pair[2].toUpperCase() ? heading.index : -1;
    const theory = cut >= 0 ? prompt.slice(0, cut).trim() : prompt;
    const lab = cut >= 0 ? prompt.slice(cut).split(/\n最后\s*\d+\s*分钟/)[0].trim() : prompt;
    const first = theory.split("\n").find(line => line.trim().replace(/^•\s*/, "").match(code)?.[1] === number);
    const focus = first?.trim().replace(/^•\s*/, "").slice(number.length).trim().split(/[。？！]/)[0];
    return [
      { ...base, track: "theory", topic: name, name: focus || name, lesson: lecture || theory },
      { ...base, track: "practice", prompt: lab, number: pair[2].toUpperCase(),
        name: cut >= 0 ? heading[2].trim() : name, lesson: lab || lecture },
    ];
  }
  const track = task.quadrant === "quick" ? "quick" :
    task.quadrant === "later" || number.startsWith("X") ? "later" :
    number.startsWith("P") ? "practice" : "theory";
  return [{ ...base, track, lesson: lecture || prompt }];
}

function next(list) {
  const pending = list.filter(item => !item.task.completed);
  return pending.find(item => item.task.quadrant === "now") || pending[0];
}

export function buildPlan(tasks) {
  const items = tasks.flatMap(course).sort((a, b) =>
    Number(!a.number) - Number(!b.number) || collator.compare(a.number, b.number));
  const tracks = Object.fromEntries(["theory", "practice", "quick", "later"]
    .map(key => [key, items.filter(item => item.track === key)]));
  const current = [next(tracks.theory), next(tracks.practice)].filter(Boolean);
  const combined = current.length === 2 && current[0].task === current[1].task;
  const text = combined ? current[0].prompt : "";
  const duration = {
    theory: Number(text.match(/理论\s*(\d+)/)?.[1]) || 110,
    practice: Number(text.match(/实战\s*(\d+)/)?.[1]) || 60,
    review: Number(text.match(/复盘\s*(\d+)/)?.[1]) || 10,
  };
  const total = current.reduce((sum, c) => sum + duration[c.track], duration.review);
  const review = "请用 " + duration.review + " 分钟带我闭卷复盘今天的学习。一次只问一题，等我回答。"
    + "最后用一行总结用时、实际学到的课号、得分、关键题、独立复现情况、实战证据、卡点和下一步。"
    + "未验证的内容请标明，不包含公司代码、日志或真实数据。";
  const daily = text || [
    "请用中文带我完成今天的学习。先问我剩余时间，逐题等我作答，先预测再验证。仅用虚构数据。",
    ...(combined ? [current[0].topic, current[0].lecture] :
      current.map(c => [duration[c.track] + " 分钟 · " + c.number + " " + c.name, c.prompt || c.lesson].join("\n"))),
    review,
  ].join("\n\n");
  const headline = combined ? current[0].topic : current[0]?.name;
  return { tracks, current, duration, total, daily, review, headline };
}

export function lessonPrompt(item, minutes) {
  return [
    "请只带我学习本课" + (minutes ? "，计划 " + minutes + " 分钟" : "") + "。中文讲解，先让我预测，一次只问一题，等我回答后再提示和验证。"
      + "用虚构数据，不外传内部信息。逐行解释代码的作用、参数、效果和例子。最后请检查我能否独立复现。",
    [item.number, item.name].filter(Boolean).join(" · "), item.topic ? item.lesson : item.prompt || item.lesson,
  ].filter(Boolean).join("\n\n");
}
