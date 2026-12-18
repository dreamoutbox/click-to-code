import { CounterCard } from "./CounterCard";

export function App() {
  return (
    <main style={{ fontFamily: "sans-serif", padding: "24px" }}>
      <h1>Click to Code: React + Vite (No Plugin)</h1>
      <p>Press Alt+Shift+C and click any element to jump to its source in VS Code.</p>
      <CounterCard />
    </main>
  );
}
