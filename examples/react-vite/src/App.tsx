import { CounterCard } from "./CounterCard";

export function App() {
  return (
    <main style={{ fontFamily: "sans-serif", padding: "24px" }}>
      <h1 data-source="src/App.tsx:6:7">Click to Code: React + Vite Example</h1>
      <p data-source="src/App.tsx:7:7">
        Press Alt+Shift+C and click any element to jump to its source in VS Code.
      </p>
      <CounterCard />
    </main>
  );
}
