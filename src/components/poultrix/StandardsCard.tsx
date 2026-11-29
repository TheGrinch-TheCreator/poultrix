import { useState } from "react";
import { piErrorMessage } from "@/lib/pi-client";
import { saveStandards, useStandards } from "@/lib/standards";
import { Card, CardTitle } from "@/components/poultrix/ui";
import { StandardsBadge } from "@/components/poultrix/StandardsBadge";
import { StandardsEditor, StandardsSummary } from "@/components/poultrix/StandardsEditor";

/** Settings: see the active standards and switch between PCARRD and custom. */
export function StandardsCard() {
  const { data: info, error, reload } = useStandards();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function choosePcarrd() {
    setBusy(true);
    setMessage("");
    try {
      await saveStandards("pcarrd");
      setMessage("PCARRD standard in use. Feeding uses it from the next session.");
      setEditing(false);
      reload();
    } catch (cause) {
      setMessage(piErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="lg:col-span-2">
      <CardTitle right={<StandardsBadge />}>Stage standards</CardTitle>
      {!info ? (
        <p className="text-sm text-muted-foreground">{error ?? "Loading standards…"}</p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Default: {info.sourceLabel}. The Finisher temperature range is set by the researchers;
            PCARRD advises heat only when necessary after Day 21.
          </p>
          {editing ? (
            <StandardsEditor
              info={info}
              onSaved={() => {
                setEditing(false);
                reload();
              }}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <>
              <StandardsSummary info={info} />
              {info.isOwner ? (
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setEditing(true)}
                    className="rounded-lg bg-[#010736] px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50 dark:bg-blue-700"
                  >
                    {info.source === "custom" ? "Edit my standards" : "Set my own standards"}
                  </button>
                  {info.source === "custom" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void choosePcarrd()}
                      className="rounded-lg border px-4 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-50"
                    >
                      {busy ? "Saving…" : "Use PCARRD standard"}
                    </button>
                  )}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Only the farm owner can change the standards.
                </p>
              )}
            </>
          )}
          {message && (
            <p role="status" className="text-sm">
              {message}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
