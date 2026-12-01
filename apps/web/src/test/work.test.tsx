import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";
import WorkPage from "../pages/WorkPage";
import { OrganatoProvider, useOrganatoUi } from "../state/OrganatoProvider";
import { seedItems, seedSettings, seedSubjects } from "../data/seed";

function SelectionProbe() {
  const { selectedItem } = useOrganatoUi();
  return (
    <output aria-label="Selected item">
      {selectedItem?.displayName ?? "None"}
    </output>
  );
}

function renderAssignments({
  creating = false,
  observeSelection = false,
} = {}) {
  return render(
    <MemoryRouter
      initialEntries={[creating ? "/assignments?new=1" : "/assignments"]}
    >
      <OrganatoProvider>
        <WorkPage />
        {observeSelection ? <SelectionProbe /> : null}
      </OrganatoProvider>
    </MemoryRouter>,
  );
}

describe("Assignment controls", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    window.history.replaceState(null, "", "/");
  });

  it("opens the Canvas source link without selecting the assignment", () => {
    renderAssignments({ observeSelection: true });
    const item = seedItems.find(
      (item) => item.displayName === "Group lab report",
    )!;
    const row = screen.getByRole("row", {
      name: "Open details for Group lab report",
    });
    const link = within(row).getByRole("link", {
      name: "Open Canvas assignment for Group lab report",
    });
    expect(link).toHaveAttribute("href", item.canvasHtmlUrl);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer");
    fireEvent.click(link);
    expect(screen.getByLabelText("Selected item")).toHaveTextContent("None");
    fireEvent.keyDown(link, { key: "Enter" });
    expect(screen.getByLabelText("Selected item")).toHaveTextContent("None");
    fireEvent.click(row);
    expect(screen.getByLabelText("Selected item")).toHaveTextContent(
      "Group lab report",
    );
  });

  it("keeps a source badge when a Canvas assignment has no link", () => {
    const item = seedItems.find(
      (item) => item.displayName === "Group lab report",
    )!;
    localStorage.setItem(
      "organato-demo-state-v1",
      JSON.stringify({
        items: [{ ...item, canvasHtmlUrl: null }],
        subjects: seedSubjects,
        settings: seedSettings,
        views: [],
      }),
    );
    renderAssignments();
    const row = screen.getByRole("row", {
      name: "Open details for Group lab report",
    });
    expect(within(row).getByLabelText("Canvas source")).toBeInTheDocument();
    expect(within(row).queryByRole("link")).not.toBeInTheDocument();
  });

  it("switches between active and all assignments", () => {
    renderAssignments();

    expect(screen.getByText("Group lab report")).toBeInTheDocument();
    expect(screen.queryByText("Scene rehearsal")).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "More assignment views" }),
    );
    fireEvent.click(screen.getByRole("option", { name: "All assignments" }));

    const count = seedItems.filter(
      (item) => item.kind === "work" && !item.archivedAt,
    ).length;
    expect(screen.getByText(`${count} assignments`)).toBeInTheDocument();
    expect(screen.getByText("Poetry analysis checkpoint")).toBeInTheDocument();
    expect(screen.getByText("Scene rehearsal")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Active assignments" }));
    expect(screen.queryByText("Scene rehearsal")).not.toBeInTheDocument();
  });

  it("clears bulk selection when a priority filter removes the selected item", () => {
    renderAssignments();
    const essay = screen.getByRole("row", {
      name: "Open details for Comparative essay draft",
    });
    fireEvent.click(within(essay).getByRole("checkbox"));
    expect(
      screen.getByRole("toolbar", { name: "Bulk actions" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    fireEvent.click(screen.getByRole("button", { name: "Filter by priority" }));
    fireEvent.click(screen.getByRole("option", { name: "Urgent" }));

    const algebra = screen.getByRole("row", {
      name: "Open details for Algebra checkpoint",
    });
    expect(within(algebra).getByRole("checkbox")).not.toBeChecked();
    expect(
      screen.queryByRole("toolbar", { name: "Bulk actions" }),
    ).not.toBeInTheDocument();
  });

  it("uses the custom date picker in the create form", () => {
    renderAssignments();
    fireEvent.click(screen.getByRole("button", { name: "New assignment" }));
    expect(
      screen.getByRole("dialog", { name: "New assignment" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Due date" }));

    const calendar = screen.getByRole("dialog", {
      name: "Due date calendar",
    });
    expect(calendar).toBeInTheDocument();
    expect(
      within(calendar).getByRole("button", { name: "Previous month" }),
    ).toBeInTheDocument();
    expect(
      within(calendar).getByRole("button", { name: "Today" }),
    ).toBeInTheDocument();
  });

  it("shows the active filter count even with the filter controls closed", () => {
    renderAssignments();

    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    fireEvent.click(screen.getByRole("button", { name: "Filter by priority" }));
    fireEvent.click(screen.getByRole("option", { name: "Urgent" }));
    const filterButton = screen.getByRole("button", { name: "Filter (1)" });
    fireEvent.click(filterButton);
    expect(filterButton).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByRole("button", { name: "Filter by priority" }),
    ).toBeNull();
    fireEvent.click(filterButton);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(
      screen.getByRole("button", { name: "Filter by subject" }),
    ).toHaveFocus();
  });

  it("opens and cancels the create form repeatedly without document navigation", () => {
    renderAssignments();

    for (let index = 0; index < 25; index += 1) {
      fireEvent.click(screen.getByRole("button", { name: "New assignment" }));
      expect(
        screen.getByRole("textbox", { name: "Work item name" }),
      ).toBeInTheDocument();
      fireEvent.change(
        screen.getByRole("textbox", { name: "Work item name" }),
        { target: { value: `Draft ${index}` } },
      );
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(
        screen.queryByRole("textbox", { name: "Work item name" }),
      ).not.toBeInTheDocument();
    }
  }, 60_000);

  it("deletes an assignment through the row action menu", () => {
    renderAssignments();

    fireEvent.click(
      screen.getByRole("button", { name: "Actions for Group lab report" }),
    );
    fireEvent.click(
      screen.getByRole("menuitem", { name: "Delete assignment" }),
    );

    const confirmation = screen.getByRole("textbox", {
      name: "Type delete to confirm assignment deletion",
    });
    const deleteButton = screen.getByRole("button", {
      name: "Delete assignment",
    });
    expect(deleteButton).toBeDisabled();

    fireEvent.change(confirmation, { target: { value: "delete" } });
    expect(deleteButton).toBeEnabled();
    fireEvent.click(deleteButton);

    expect(screen.queryByText("Group lab report")).not.toBeInTheDocument();
  });

  it("keeps large assignment lists bounded and paginated", () => {
    const template = seedItems.find(
      (item) =>
        item.kind === "work" &&
        item.classification === "assignment" &&
        item.workingStatus === "not_started",
    )!;
    const items = Array.from({ length: 2_000 }, (_, index) => ({
      ...template,
      id: `large-assignment-${index + 1}`,
      canvasAssignmentId: `canvas-large-assignment-${index + 1}`,
      displayName: `Large assignment ${String(index + 1).padStart(3, "0")}`,
      sourceName: `Large assignment ${String(index + 1).padStart(3, "0")}`,
      history: [],
    }));
    localStorage.setItem(
      "organato-demo-state-v1",
      JSON.stringify({
        items,
        subjects: seedSubjects,
        settings: seedSettings,
        views: [],
      }),
    );

    renderAssignments();

    expect(screen.getByText("1–50 of 2000")).toBeInTheDocument();
    expect(screen.getByText("Large assignment 001")).toBeInTheDocument();
    expect(screen.queryByText("Large assignment 051")).not.toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(51);

    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(screen.getByText("51–100 of 2000")).toBeInTheDocument();
    expect(screen.getByText("Large assignment 051")).toBeInTheDocument();
    expect(screen.queryByText("Large assignment 001")).not.toBeInTheDocument();
  }, 30_000);
});
