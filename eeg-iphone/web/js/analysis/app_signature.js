// Analysis › Distraction signature: what the waves do in the seconds before you notice you have been
// distracted, compared with the moments far from the distractions (all the meditations together).

import { tr } from "../lang.js";
import { distractionSignature } from "./calculations.js";
import { Shell } from "./common.js";
import { signaturePage } from "./pages.js";

export async function open(body, { showAlert }) {
  const shell = new Shell(body, { showAlert });
  const { content } = shell.page(tr("Distraction signature", "Firma della distrazione"));
  shell.waiting(content);
  try {
    const ctx = await shell.context();
    shell.frame(content, signaturePage(distractionSignature(ctx.sessions), ctx.sessions.length));
  } catch (e) {
    console.error(e);
    shell.message(content, tr("I cannot read the meditations", "Non riesco a leggere le meditazioni"), e.message);
  }
  return { close: () => shell.close() };
}
