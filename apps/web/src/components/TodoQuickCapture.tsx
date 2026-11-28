import { useId, useState } from "react";
import { useOrganatoActions } from "../state/OrganatoProvider";
import { AiQuickAdd } from "./ai/AiQuickAdd";
import { useAiAvailable } from "./ai/useAiSuggestion";

export function TodoQuickCapture({
  onCreated,
}: {
  onCreated?: ((id: string) => void) | undefined;
}) {
  const { dispatch } = useOrganatoActions();
  const [name, setName] = useState("");
  const inputId = useId();
  const aiAvailable = useAiAvailable();
  if (aiAvailable)
    return <AiQuickAdd variant="toolbar" onCreated={onCreated} />;
  return (
    <section
      className="ai-creation ai-creation--toolbar"
      aria-label="Quick capture"
    >
      <label className="ai-capture-label" htmlFor={inputId}>
        Quick to-do
      </label>
      <form
        className="ai-capture"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          dispatch({ type: "addTodo", name: name.trim(), onCreated });
          setName("");
        }}
      >
        <input
          id={inputId}
          aria-label="What needs doing?"
          placeholder="What needs doing?"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button
          type="submit"
          className="text-button"
          aria-label="Add an undated to-do"
          disabled={!name.trim()}
        >
          Add
        </button>
      </form>
    </section>
  );
}
