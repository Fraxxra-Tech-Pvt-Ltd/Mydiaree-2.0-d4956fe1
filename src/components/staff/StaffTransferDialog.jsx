import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, Loader2, Search, Users, X } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { IMG_BASE_API } from "@/api/imageapi";
import { cn } from "@/lib/utils";
import { staffService } from "@/services/admin/staffService";
import { toast } from "sonner";

const TRANSFER_LIMIT = 100;
const copyHint = "When checked, selected Staff get the source center’s permissions at the destination. Existing destination permissions are preserved.";
const clearStyle = "bg-rose-100 text-rose-800 hover:bg-rose-200 dark:bg-rose-950 dark:text-rose-200 dark:hover:bg-rose-900";

function initials(name) {
  return (name || "Staff").trim().split(/\s+/).slice(0, 2)
    .map((word) => word.charAt(0)).join("").toUpperCase() || "S";
}

function avatarUrl(path) {
  if (!path) return undefined;
  return /^https?:\/\//i.test(path) ? path : `${IMG_BASE_API}${path}`;
}

export function StaffTransferDialog({ centerId, centres, onClose, onTransferred }) {
  const [destination, setDestination] = useState("");
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState(() => new Set());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [copyPermissions, setCopyPermissions] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [mode, setMode] = useState("");
  const [saveError, setSaveError] = useState("");

  const sourceName = centres.find((center) => String(center.id) === String(centerId))?.name;
  const destinations = Array.from(new Map(centres
    .filter((center) => Number(center.id) > 0 && String(center.id) !== String(centerId))
    .map((center) => [String(center.id), center])).values());
  const target = destinations.find((center) => String(center.id) === destination);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setLoadError("");
    setRows([]);
    setDestination("");
    setCopyPermissions(null);
    setConfirming(false);
    setSaveError("");
    setMode("");
    setSelected(new Set());

    async function loadStaff() {
      const staffById = new Map();
      try {
        for (let page = 1; current; page += 1) {
          const response = await staffService.getStaffSettings({
            center_id: centerId,
            user_type: "Staff",
            page,
            per_page: 100,
          });
          if (!current) return;

          const staff = response.data?.staff;
          if (!response.status || !Array.isArray(staff?.data)) {
            throw new Error(response.message || "Could not load staff.");
          }

          for (const person of staff.data) {
            if (person.userType === "Staff" && person.id != null) {
              staffById.set(String(person.id), person);
            }
          }

          const lastPage = Number(staff.last_page ?? response.pagination?.last_page ?? 1);
          if (!Number.isInteger(lastPage) || lastPage < 1 ||
              Number(staff.current_page ?? page) !== page) {
            throw new Error("Could not verify the staff list. Please retry.");
          }
          if (page >= lastPage) {
            const total = Number(staff.total ?? response.pagination?.total ?? staffById.size);
            if (staffById.size !== total) {
              throw new Error("The staff list changed during loading. Please retry.");
            }
            break;
          }
          if (!staff.data.length) throw new Error("Incomplete staff list. Please retry.");
        }

        if (current) setRows([...staffById.values()]);
      } catch (error) {
        if (current) {
          setLoadError(error?.response?.data?.message || error.message || "Could not load staff.");
        }
      } finally {
        if (current) setLoading(false);
      }
    }

    loadStaff();
    return () => { current = false; };
  }, [centerId, retryCount]);

  const visibleRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter((person) =>
      [person.name, person.email].some((value) => (value || "").toLowerCase().includes(query)),
    );
  }, [rows, search]);

  const selectedRows = rows.filter((person) => selected.has(String(person.id)));
  const unselectedVisible = visibleRows.filter((person) => !selected.has(String(person.id)));
  const remainingSlots = TRANSFER_LIMIT - selected.size;

  function togglePerson(id) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else if (next.size < TRANSFER_LIMIT) next.add(id);
      return next;
    });
  }

  const allMatching = visibleRows.length > 0 && unselectedVisible.length === 0;
  const canContinue = !loading && !loadError && !saving && !!target && selected.size > 0 && copyPermissions !== null;

  useEffect(() => {
    if (!selected.size) setCopyPermissions(null);
  }, [selected.size]);

  function toggleMatching() {
    if (!allMatching && unselectedVisible.length > remainingSlots) {
      toast.error("You can select up to 100 staff. Narrow the search or select individually.");
      return;
    }
    const next = new Set(selected);
    for (const person of visibleRows) {
      if (allMatching) next.delete(String(person.id));
      else next.add(String(person.id));
    }
    setSelected(next);
  }

  function review(event) {
    event.preventDefault();
    if (!canContinue) return;
    setMode("");
    setSaveError("");
    setConfirming(true);
  }

  async function transfer() {
    if (!confirming || !mode || !canContinue) return;
    setSaving(true);
    setSaveError("");
    try {
      const result = await staffService.transferStaff({
        source_center_id: centerId,
        destination_center_id: destination,
        staff_ids: [...selected],
        mode,
        copy_permissions: copyPermissions,
      });
      if (!result.status) throw new Error(result.message || "Could not transfer staff.");
      toast.success(result.message || "Staff transferred.");
      onClose();
      onTransferred();
    } catch (error) {
      setSaveError(error?.response?.data?.message || error.message || "Could not transfer staff.");
    } finally {
      setSaving(false);
    }
  }

  if (confirming) {
    return (
      <Dialog key="confirm" open onOpenChange={(open) => { if (!open && !saving) setConfirming(false); }}>
        <DialogContent className="max-h-[90dvh] w-[95vw] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Confirm staff transfer</DialogTitle>
            <DialogDescription>
              {selected.size} selected · {sourceName || "Current center"} → {target?.name || "Destination unavailable"}
            </DialogDescription>
          </DialogHeader>
          <fieldset disabled={saving} className="space-y-2">
            <legend className="sr-only">Choose how to transfer staff</legend>
            {[
              ["keep", "Keep Staff at both centers",
                "Add destination access. Keep source membership, rooms and permissions."],
              ["move", "Move Staff to the destination",
                "Remove source membership, room assignments and center permissions. Past records stay at the source."],
            ].map(([value, title, description]) => (
              <label key={value} className={cn(
                "flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors",
                mode === value ? "border-primary bg-primary/5" : "hover:bg-muted/50",
              )}>
                <input type="radio" name="transfer-mode" value={value} checked={mode === value}
                  className="mt-1 accent-primary" onChange={() => { setMode(value); setSaveError(""); }} />
                <span>
                  <span className="block text-sm font-semibold">{title}</span>
                  <span className="mt-1 block text-sm text-muted-foreground">{description}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="rounded-lg bg-muted p-3 text-sm">
            {copyPermissions
              ? "Copy source permissions where available. Keep any existing destination permissions."
              : "Keep existing destination permissions. New memberships without permissions use Staff defaults."}
          </p>
          {saveError && <p role="alert" className="text-sm text-destructive">{saveError}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={() => setConfirming(false)}>Back</Button>
            <Button type="button" disabled={!mode || !canContinue} onClick={transfer}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {saving ? "Saving…" : mode === "move" ? "Confirm move" : mode === "keep" ? "Confirm both centers" : "Confirm"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog key="picker" open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0 w-[96vw] sm:max-w-3xl">
        <DialogHeader className="border-b px-5 py-5 pr-12 text-left sm:px-6">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-primary/10 p-2.5 text-primary">
              <Users className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <DialogTitle>Transfer staff</DialogTitle>
              <DialogDescription className="mt-1">
                Select staff from {sourceName || "the current center"}.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={review} className="flex min-h-0 flex-col">
          <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
            <div className="space-y-1.5">
              <label htmlFor="transfer-destination" className="text-sm font-medium">
                Destination center
              </label>
              <select
                id="transfer-destination"
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                required
                disabled={saving || !destinations.length}
                value={destination}
                onChange={(event) => setDestination(event.target.value)}
              >
                <option value="">{destinations.length ? "Select a center" : "No other linked centers"}</option>
                {destinations.map((center) => (
                  <option key={center.id} value={center.id}>{center.name}</option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span aria-live="polite" className="whitespace-nowrap font-medium tabular-nums">
                {rows.length} Staff available · <span className="text-primary">{selected.size} selected</span>
              </span>
              {selected.size > 0 && (
                <div role="radiogroup" aria-label="Copy permissions" aria-required="true"
                  className="inline-flex items-center gap-1 whitespace-nowrap">
                  <TooltipProvider delayDuration={200}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button type="button" className="px-1 font-medium underline decoration-dotted underline-offset-4"
                          aria-description={copyHint}>
                          Copy permissions? <span className="text-destructive" aria-hidden="true">*</span>
                        </button>
                      </TooltipTrigger>
                      <TooltipContent className="z-[70] max-w-64">{copyHint}</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                  <div className="inline-flex shrink-0 rounded-full border bg-muted p-0.5">
                    {[true, false].map((choice) => (
                      <label key={String(choice)} className={cn(
                        "relative inline-flex h-7 w-14 cursor-pointer select-none items-center justify-center gap-1 rounded-full text-xs font-semibold transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-1",
                        copyPermissions !== choice
                          ? "text-muted-foreground hover:bg-background hover:text-foreground"
                          : choice
                            ? "bg-green-700 text-white shadow-sm hover:bg-green-800"
                            : "bg-red-700 text-white shadow-sm hover:bg-red-800",
                      )}>
                        <input type="radio" name="copy_permissions" required
                          value={String(choice)} checked={copyPermissions === choice}
                          onChange={() => setCopyPermissions(choice)}
                          className="sr-only" />
                        {copyPermissions === choice && <Check aria-hidden="true" className="h-3 w-3" />}
                        {choice ? "Yes" : "No"}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <Button type="button" size="sm" variant="secondary"
                className={cn("h-8 px-2.5 text-xs", allMatching && clearStyle)}
                disabled={loading || saving || !visibleRows.length}
                onClick={toggleMatching}>
                {allMatching ? "Clear matching" : "Select all matching"}
              </Button>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <Input
                type="search"
                aria-label="Search staff by name or email"
                placeholder="Search by name or email"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                disabled={saving}
                className="h-10 pl-9"
              />
            </div>

            {!!selectedRows.length && (
              <div className="flex max-h-24 flex-wrap items-center gap-2 overflow-y-auto rounded-lg bg-muted/50 p-2">
                {selectedRows.map((person) => (
                  <button
                    key={person.id}
                    type="button"
                    className="inline-flex max-w-full items-center gap-1 rounded-full border bg-background px-2 py-1 text-xs hover:border-primary"
                    disabled={saving}
                    onClick={() => togglePerson(String(person.id))}
                    aria-label={`Deselect ${person.name || person.email || "staff member"}`}
                  >
                    <span className="truncate">{person.name || person.email || "Staff"}</span>
                    <X className="h-3 w-3 shrink-0" aria-hidden="true" />
                  </button>
                ))}
                <Button type="button" size="sm" variant="secondary" className={cn("h-7 px-2 text-xs", clearStyle)} disabled={saving} onClick={() => setSelected(new Set())}>
                  Clear selections
                </Button>
              </div>
            )}

            {!remainingSlots && <p className="text-xs text-muted-foreground">Maximum {TRANSFER_LIMIT} staff per transfer.</p>}

            {loading ? (
              <p role="status" className="flex items-center gap-2 rounded-xl border p-4 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading staff…
              </p>
            ) : loadError ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4">
                <p role="alert" className="text-sm text-destructive">{loadError}</p>
                <Button type="button" size="sm" variant="outline" onClick={() => setRetryCount((count) => count + 1)}>
                  Retry
                </Button>
              </div>
            ) : !visibleRows.length ? (
              <p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">
                {rows.length ? "No staff match your search." : "No staff are assigned to this center."}
              </p>
            ) : (
              <div className="grid max-h-[40dvh] gap-2 overflow-y-auto p-1 sm:grid-cols-2">
                {visibleRows.map((person) => {
                  const id = String(person.id);
                  const checked = selected.has(id);
                  const status = (person.status || "").toUpperCase();
                  const statusLabel = { ACTIVE: "Active", "IN-ACTIVE": "Inactive", PENDING: "Pending" }[status];
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={checked}
                      disabled={saving || (!checked && !remainingSlots)}
                      onClick={() => togglePerson(id)}
                      className={cn(
                        "flex min-w-0 items-center gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                        checked ? "border-primary bg-primary/5" : "bg-card hover:border-primary/50 hover:bg-muted/40",
                      )}
                    >
                      <Avatar className="h-9 w-9 shrink-0">
                        <AvatarImage src={avatarUrl(person.imageUrl)} alt="" className="object-cover" />
                        <AvatarFallback className="bg-primary/10 text-xs text-primary">{initials(person.name)}</AvatarFallback>
                      </Avatar>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{person.name || "Unnamed staff"}</span>
                        <span className="block truncate text-xs text-muted-foreground">{person.email || "No email"}</span>
                        {statusLabel && (
                          <span className={cn("mt-1 inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium", {
                            ACTIVE: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                            "IN-ACTIVE": "bg-muted text-muted-foreground",
                            PENDING: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
                          }[status])}>
                            {statusLabel}
                          </span>
                        )}
                      </span>
                      <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded border", checked && "border-primary bg-primary text-primary-foreground")}>
                        {checked && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-4 sm:px-6">
            <p className="text-xs text-muted-foreground">Existing records stay at the current center.</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={!canContinue}>
                Continue <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}