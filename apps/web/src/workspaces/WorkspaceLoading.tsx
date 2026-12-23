/** No private data, guessed metrics, or network calls in loading states. */
export function WorkspaceLoading({ label = 'Loading this page…' }: { label?: string }) {
  return (
    <section className="q-skel" role="status" aria-live="polite" aria-busy="true">
      <p>{label}</p>
      <div className="q-skel__brief" aria-hidden="true">
        <span className="q-skel__bar q-skel__bar--greet" />
        <span className="q-skel__bar q-skel__bar--why" />
        <div className="q-skel__focus">
          {[0, 1, 2].map((key) => <span key={key} className="q-skel__focuscard" />)}
        </div>
        <span className="q-skel__bar q-skel__bar--line" />
        <span className="q-skel__bar q-skel__bar--line" />
      </div>
    </section>
  );
}
