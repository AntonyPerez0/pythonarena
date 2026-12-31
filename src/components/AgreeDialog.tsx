// "Before you run code": asks a visitor to accept the terms before their first program runs
// (src/lib/agree.ts says when). App shows it once, so there is never more than one on the page.
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type MouseEvent } from "react";
import { useLocation } from "react-router-dom";
import { answerQuestion, openQuestion, subscribeQuestion, type Question } from "../lib/agree";

export default function AgreeDialog() {
  const question = useSyncExternalStore(subscribeQuestion, openQuestion, () => null);
  return question && <Ask question={question} />;
}

function Ask({ question }: { question: Question }) {
  const box = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);

  const answer = (agreed: boolean) => {
    // Closed first: that gives the focus back to what had it, before the page changes.
    box.current?.close();
    answerQuestion(question, agreed);
  };

  useLayoutEffect(() => {
    if (!box.current?.open) box.current?.showModal();
    // Not on a button: a key still held down from Run would answer.
    title.current?.focus();
  }, []);

  // The page behind has shortcuts of its own (Esc leaves a Deathmatch run, Enter starts one): not now.
  useEffect(() => {
    const keep = (e: KeyboardEvent) => e.stopPropagation();
    window.addEventListener("keydown", keep, true);
    return () => window.removeEventListener("keydown", keep, true);
  }, []);

  // Back, Forward or another link in the address bar: the page that asked is gone, and its run with it.
  const location = useLocation();
  const asked = useRef(location);
  useEffect(() => {
    if (location !== asked.current) answer(false);
  }, [location]);

  /** A button's click, but not the second click of a double-click on Run that lands where the button appeared. */
  const click = (agreed: boolean) => (e: MouseEvent) => {
    if (e.detail < 2) answer(agreed);
  };

  return (
    <dialog ref={box} className="agree" aria-labelledby="agree-h" aria-describedby="agree-text" onClose={() => answerQuestion(question, false)}>
      <h2 id="agree-h" ref={title} tabIndex={-1}>
        Before you run code
      </h2>
      <div id="agree-text">
        <ul>
          <li>You are responsible for the code you run and for what it does.</li>
          <li>Don't use Python Arena to attack, harm or deceive anyone, or to break the law.</li>
          <li>Python Arena comes without warranty, and its author's liability is limited as far as the law allows.</li>
        </ul>
        <p>
          By choosing "I agree", you accept the{" "}
          <a href={`${import.meta.env.BASE_URL}terms/`} target="_blank" rel="noopener noreferrer">
            Terms<span className="visually-hidden"> (opens in a new tab)</span>
          </a>
          .
        </p>
      </div>
      <div className="actions">
        <button type="button" className="btn btn-primary" onClick={click(true)}>
          I agree
        </button>
        <button type="button" className="btn" onClick={click(false)}>
          Not now
        </button>
      </div>
    </dialog>
  );
}
