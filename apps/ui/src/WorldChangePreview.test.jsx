import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import WorldChangePreview from "./WorldChangePreview.jsx";

const scope = {
  worldId: "w",
  timeline: "main",
  at: "9223372036854775807",
  revision: 3,
};
const king = {
  kind: "entity",
  id: "king",
  label: "Aldric",
  attributes: { fate: "Dead" },
};
const survivor = { ...king, attributes: { fate: "Alive" } };
const props = {
  scope,
  path: "/w",
  onInspect: vi.fn(),
  operations: [{ action: "put", id: "king", record: survivor }],
};
const preview = {
  baseRevision: 3,
  currentRevision: 3,
  timeline: "main",
  at: scope.at,
  records: [{ id: "king", before: king, after: survivor }],
  outsideScope: [],
  related: [
    { id: "burial", label: "Royal funeral", kind: "event", source: "annals" },
  ],
  total: 1,
};

it("checks the original pin only on request, separates rule errors and verifies the saved diff", async () => {
  const api = vi
    .fn()
    .mockResolvedValueOnce({
      ...preview,
      validationError: "invalid life dates",
    })
    .mockResolvedValueOnce({
      ...preview,
      records: [
        {
          id: "king",
          before: king,
          after: { ...survivor, label: "Aldric II" },
        },
      ],
    })
    .mockResolvedValueOnce({
      baseRevision: 3,
      records: [
        {
          before: king,
          id: "king",
          after: {
            label: "Aldric II",
            kind: "entity",
            id: "king",
            attributes: { fate: "Alive" },
          },
        },
      ],
    });
  const { rerender } = render(<WorldChangePreview {...props} api={api} />);
  expect(api).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Preview consequences"));
  await screen.findByText(/Rule violation/);
  expect(screen.getByText("Dead")).toBeVisible();
  expect(screen.getByText("Alive")).toBeVisible();
  const [url, body] = api.mock.calls[0];
  expect(url).toBe("/w/changes/preview?limit=6&offset=0");
  expect(body).toEqual({
    baseRevision: 3,
    timeline: "main",
    at: scope.at,
    operations: props.operations,
  });
  fireEvent.click(screen.getByText(/Royal funeral/));
  fireEvent.click(screen.getByText("Source · annals"));
  expect(props.onInspect.mock.calls).toEqual([
    [{ ...scope, id: "burial" }],
    [{ ...scope, id: "annals" }],
  ]);
  const edited = {
    ...props,
    operations: [
      { ...props.operations[0], record: { ...survivor, label: "Aldric II" } },
    ],
  };
  rerender(<WorldChangePreview {...edited} api={api} />);
  expect(screen.queryByText(/Rule violation/)).toBeNull();
  await screen.findByText("Aldric II");
  rerender(<WorldChangePreview {...edited} api={api} savedId="saved" />);
  await screen.findByText("The saved proposal matches the preview.");
  expect(api.mock.calls.at(-1)).toEqual(["/w/changes/saved/diff"]);
});

it("rejects a mismatched response, keeps stale comparisons distinct and never retries a save", async () => {
  const api = vi
    .fn()
    .mockResolvedValueOnce({ ...preview, at: "0" })
    .mockResolvedValueOnce({
      ...preview,
      currentRevision: 9,
      outsideScope: ["succession"],
    });
  render(<WorldChangePreview {...props} api={api} />);
  fireEvent.click(screen.getByText("Preview consequences"));
  fireEvent.click(await screen.findByText("Retry preview"));
  await screen.findByText(/Canon has reached revision 9/);
  expect(screen.getByText(/Outside this timeline/)).toHaveTextContent(
    "succession",
  );
  expect(screen.queryByText(/rules passed/)).toBeNull();
  expect(api.mock.calls.map(([path]) => path)).toEqual(
    Array(2).fill("/w/changes/preview?limit=6&offset=0"),
  );
});

it("discards a late check when the working copy changes", async () => {
  let release;
  const api = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    )
    .mockResolvedValueOnce({ ...preview, validationError: "newer issue" });
  const { rerender } = render(<WorldChangePreview {...props} api={api} />);
  fireEvent.click(screen.getByText("Preview consequences"));
  await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
  rerender(
    <WorldChangePreview
      {...props}
      api={api}
      operations={[{ action: "delete", id: "king" }]}
    />,
  );
  await screen.findByText(/newer issue/);
  release(preview);
  expect(api.mock.calls[0][2].signal.aborted).toBe(true);
  expect(screen.queryByText(/rules passed/)).toBeNull();
});
