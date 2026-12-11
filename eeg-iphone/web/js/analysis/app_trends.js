// Analysis › Trends: the meditations one after the other (calm, distractions, score) and what goes together
// with your score, sleep and coffee. A tap on a session opens it from the inside.

import { tr } from "../lang.js";
import { associations } from "./calculations.js";
import { Shell } from "./common.js";
import { trendsPage } from "./pages.js";

export async function open(body, { showAlert }) {
  const shell = new Shell(body, { showAlert });
  const { content } = shell.page(tr("Trends", "Andamento"));
  shell.waiting(content);
  try {
    const ctx = await shell.context();
    const metrics = ctx.analysis.rows.map((r) => r.m);
    shell.frame(content, trendsPage(ctx.analysis, associations(metrics), ctx.errors));
  } catch (e) {
    console.error(e);
    shell.message(content, tr("I cannot read the meditations", "Non riesco a leggere le meditazioni"), e.message);
  }
  return { close: () => shell.close() };
}
