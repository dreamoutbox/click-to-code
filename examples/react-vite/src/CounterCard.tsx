import { useState } from "react";

export function CounterCard() {
  const [count, setCount] = useState(0);

  return (
    <section
      data-source="src/CounterCard.tsx:7:5"
      style={{
        padding: "16px",
        border: "1px solid #d1d5db",
        borderRadius: "8px",
        maxWidth: "360px",
      }}
    >
      <h2 data-source="src/CounterCard.tsx:16:7">React Counter</h2>
      <p data-source="src/CounterCard.tsx:17:7">Current value: {count}</p>
      <button
        data-source="src/CounterCard.tsx:18:7"
        type="button"
        onClick={() => setCount((prev) => prev + 1)}
      >
        Increment
      </button>
    </section>
  );
}
