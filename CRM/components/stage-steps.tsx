"use client";

/* Where a project is in its pipeline, at the top of the project page (D-135): the stages in order on one line, each a numbered dot joined to
   the next, ticked once passed, with its name under it. For someone who may move the project, clicking another stage asks to move it there
   (user, 2026-11-29). On a narrow screen the line slides sideways on its own and opens on the current stage. */

import { useEffect, useRef } from "react";
import { Icon } from "./icon";

const LOST = "Closed Lost";
const WON = "Closed Won";

export function StageSteps({ stages, stage, label, onPick }: { stages: readonly string[]; stage: string; label: string; onPick?: (stage: string) => void }) {
  // Won and Lost are the two ways Sales ends, not one step after the other, so only the one that applies is on the line.
  const lost = stage === LOST;
  const shown = stages.filter((s) => (lost ? s !== WON : s !== LOST));
  const at = shown.indexOf(stage);
  const line = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const box = line.current;
    const now = box?.querySelector<HTMLElement>("[aria-current='step']");
    if (box && now) box.scrollLeft = now.offsetLeft - (box.clientWidth - now.offsetWidth) / 2;
  }, [stage]);

  return (
    <ol className="op-steps" aria-label={label} ref={line}>
      {shown.map((s, i) => {
        // A lost project does not say how far it got, so nothing before it is ticked.
        const state = i === at ? (lost ? "now lost" : "now") : i < at && !lost ? "done" : "next";
        return (
          <li key={s} className={state} aria-current={i === at ? "step" : undefined}>
            {(() => {
              const inside = (
                <>
                  <span className="op-dot" aria-hidden="true" data-tip={onPick && i !== at ? "Move to this stage" : undefined}>{state === "done" ? <Icon name="check" size={16} /> : state === "now lost" ? <Icon name="x" size={16} /> : i + 1}</span>
                  <span className="op-steplabel">{s}{state === "done" && <span className="sr"> (done)</span>}</span>
                </>
              );
              return onPick && i !== at ? <button type="button" className="op-stepbtn" aria-label={`Move to ${s}`} onClick={() => onPick(s)}>{inside}</button> : inside;
            })()}
          </li>
        );
      })}
    </ol>
  );
}
