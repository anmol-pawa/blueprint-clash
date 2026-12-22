/** Renders `backticked` spans of interviewer text as inline code (the banks write code names that way). */
export function Ticks({ text }: { text: string }) {
  const parts = text.split("`");
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <code key={i} className="[overflow-wrap:anywhere] rounded bg-black/30 px-1 font-mono text-[0.92em] text-sky-200">
            {p}
          </code>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}
