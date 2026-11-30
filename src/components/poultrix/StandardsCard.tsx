import { useState } from "react";
import { piErrorMessage } from "@/lib/pi-client";
import { saveStandards, useStandards } from "@/lib/standards";
import { Card, CardTitle } from "@/components/poultrix/ui";
import { StandardsBadge } from "@/components/poultrix/StandardsBadge";
import {
  StandardsConfirm,
  StandardsEditor,
  StandardsSummary,
} from "@/components/poultrix/StandardsEditor";
import { standardsChanges } from "@/components/poultrix/standards-changes";

/** Settings: see the active standards and switch between PCARRD and custom. */
export function StandardsCard() {
  const { data: info, error, reload } = useStandards();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [confirmPcarrd, setConfirmPcarrd] = useState(false);

  async function choosePcarrd() {
    setBusy(true);
    setMessage("");
    try {
      await saveStandards("pcarrd");
      setMessage(
        "PCARRD standard in use. The controller now holds its temperatures; feeding uses it from the next session.",
      );
      setConfirmPcarrd(false);
      setEditing(false);
      reload();
    } catch (cause) {
      setMessage(piErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardTitle right={<StandardsBadge />}>Stage standards</CardTitle>
      {!info ? (
        <p className="text-sm text-muted-foreground">{error ?? "Loading standards…"}</p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            How much to feed, when, and which temperatures to hold in each stage. Default:{" "}
            {info.sourceLabel}.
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
              <p className="text-xs text-muted-foreground">
                The Finisher temperature range is set by the researchers; PCARRD advises heat only
                when necessary after day 21.
              </p>
              {info.isOwner && confirmPcarrd ? (
                <StandardsConfirm
                  changes={standardsChanges(info.active, info.pcarrd)}
                  yes="Use PCARRD standard"
                  busy={busy}
                  onYes={() => void choosePcarrd()}
                  onCancel={() => setConfirmPcarrd(false)}
                />
              ) : info.isOwner ? (
                <div className="flex flex-col gap-3 sm:flex-row">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setEditing(true)}
                    className="inline-flex h-12 items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  >
                    {info.source === "custom" ? "Edit my standards" : "Set my own standards"}
                  </button>
                  {info.source === "custom" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmPcarrd(true)}
                      className="inline-flex h-12 items-center justify-center rounded-lg border px-5 text-sm font-semibold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    >
                      Use PCARRD standard…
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
