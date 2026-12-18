import { useState } from "react";

export function CounterCard() {
  const [count, setCount] = useState(0);

  return (
    <section
      style={{
        padding: "16px",
        border: "1px solid #d1d5db",
        borderRadius: "8px",
        maxWidth: "360px",
      }}
    >
      <h2>React Counter</h2>
      <p>Current value: {count}</p>
      <button type="button" onClick={() => setCount((prev) => prev + 1)}>
        Increment
      </button>
    </section>
  );
}
