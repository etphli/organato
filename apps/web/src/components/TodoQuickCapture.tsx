import { useId, useState } from "react";
import { useOrganatoActions } from "../state/OrganatoProvider";
import { AiQuickAdd } from "./ai/AiQuickAdd";
import { useAiAvailable } from "./ai/useAiSuggestion";

export function TodoQuickCapture({
  onCapture,
}: {
  onCapture?: (name: string) => void;
}) {
  const { dispatch } = useOrganatoActions();
  const [name, setName] = useState("");
  const inputId = useId();
  const aiAvailable = useAiAvailable();
  if (aiAvailable)
    return (
      <AiQuickAdd variant="toolbar" onSaved={({ name }) => onCapture?.(name)} />
    );
  return (
    <section
      className="ai-creation ai-creation--toolbar"
      aria-label="Quick capture"
    >
      <label className="ai-capture-label" htmlFor={inputId}>
        Quick add
      </label>
      <form
        className="ai-capture"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          onCapture?.(name.trim());
          dispatch({ type: "addTodo", name: name.trim() });
          setName("");
        }}
      >
        <input
          id={inputId}
          placeholder="Add a to-do…"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button type="submit" className="text-button" disabled={!name.trim()}>
          Add
        </button>
      </form>
    </section>
  );
}
