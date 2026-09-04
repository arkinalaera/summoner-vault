import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import type { Account, Region } from "@/types/account";
import { Eye, EyeOff, Loader2, MonitorCog, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TagBadge } from "@/components/account/TagBadge";
import { REGIONS } from "@/constants/game";
import { describeRiotError, fetchSummonerData } from "@/lib/riot-api";
import { getProfileIconUrl } from "@/lib/ddragon";
import { useLcu } from "@/state/lcu-context";
import { AVAILABILITY_LABEL, type Availability } from "@/state/client-context";
import { useToast } from "@/hooks/use-toast";

/** Values known before the dialog opens (e.g. the account signed in to the League client). */
export interface AccountPrefill {
  summonerName?: string;
  region?: Region;
  puuid?: string;
  iconUrl?: string;
  level?: number;
}

interface AccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account?: Account;
  onSave: (account: Account) => void | Promise<void>;
  existingTags?: string[];
  prefill?: AccountPrefill;
}

interface FormState {
  summonerName: string;
  accountName: string;
  region: Region;
  login: string;
  password: string;
  notes: string;
  tags: string[];
  /** "" keeps whatever status the client has */
  preferredAvailability: "" | Availability;
}

interface Preview {
  name: string;
  iconUrl: string;
  level: number;
  rank: string;
  /** PUUID known for this Riot ID (from the Riot API or the League client) */
  puuid?: string;
  /** true when `puuid` is the League client's id, which is not the Riot API's */
  fromClient?: boolean;
}

const EMPTY: FormState = { summonerName: "", accountName: "", region: "EUW", login: "", password: "", notes: "", tags: [], preferredAvailability: "" };
const KEEP_STATUS = "keep";

const SUGGESTED_TAGS = ["Main", "Smurf", "Shared", "Flex only", "Decay watch"];

export function AccountDialog({ open, onOpenChange, account, onSave, existingTags = [], prefill }: AccountDialogProps) {
  const { toast } = useToast();
  const lcu = useLcu();
  const [form, setForm] = useState<FormState>(EMPTY);
  const [showPassword, setShowPassword] = useState(false);
  const [checking, setChecking] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [tagInput, setTagInput] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (account) {
      setForm({
        summonerName: account.summonerName,
        accountName: account.accountName ?? "",
        region: account.region,
        login: account.login,
        password: account.password,
        notes: account.notes ?? "",
        tags: account.tags ?? [],
        preferredAvailability: account.preferredAvailability ?? "",
      });
      setPreview(null);
    } else {
      setForm({ ...EMPTY, summonerName: prefill?.summonerName ?? "", region: prefill?.region ?? EMPTY.region });
      setPreview(
        prefill?.summonerName
          ? { name: prefill.summonerName, iconUrl: prefill.iconUrl ?? "", level: prefill.level ?? 0, rank: "Signed in to the League client", puuid: prefill.puuid, fromClient: true }
          : null,
      );
    }
    setShowPassword(false);
    setTagInput("");
  }, [account, open, prefill]);

  const riotIdValid = useMemo(() => /^.{3,16}#.{2,5}$/.test(form.summonerName.trim()), [form.summonerName]);
  const canSubmit = form.summonerName.trim().length > 0 && form.login.trim().length > 0 && form.password.length > 0 && !saving;

  const clientSummoner = lcu.isConnected && lcu.status.loggedIn ? lcu.status.summoner : null;
  const clientMatchesForm = !!clientSummoner && clientSummoner.riotId.toLowerCase() === form.summonerName.trim().toLowerCase();

  const suggestions = useMemo(() => {
    const pool = [...new Set([...existingTags, ...SUGGESTED_TAGS])];
    return pool.filter((t) => !form.tags.some((x) => x.toLowerCase() === t.toLowerCase())).slice(0, 6);
  }, [existingTags, form.tags]);

  const addTag = (raw: string) => {
    const tag = raw.trim().replace(/\s+/g, " ").slice(0, 20);
    if (!tag) return;
    if (form.tags.some((t) => t.toLowerCase() === tag.toLowerCase())) {
      setTagInput("");
      return;
    }
    setForm((f) => ({ ...f, tags: [...f.tags, tag] }));
    setTagInput("");
  };

  const onTagKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addTag(tagInput);
    } else if (event.key === "Backspace" && tagInput === "" && form.tags.length > 0) {
      setForm((f) => ({ ...f, tags: f.tags.slice(0, -1) }));
    }
  };

  const useClientAccount = () => {
    if (!clientSummoner) return;
    setForm((f) => ({ ...f, summonerName: clientSummoner.riotId, region: lcu.status.region ?? f.region }));
    setPreview({
      name: clientSummoner.riotId,
      iconUrl: getProfileIconUrl(clientSummoner.profileIconId),
      level: clientSummoner.summonerLevel,
      rank: "Signed in to the League client",
      puuid: clientSummoner.puuid,
      fromClient: true,
    });
  };

  const handleCheck = async () => {
    if (!form.summonerName.trim()) {
      toast({ title: "Enter a Riot ID first", description: "Use the name#tag format, for example Faker#KR1.", variant: "destructive" });
      return;
    }
    setChecking(true);
    try {
      const data = await fetchSummonerData(form.summonerName.trim(), form.region);
      setPreview({
        name: data.summonerName,
        iconUrl: data.iconUrl,
        level: data.summonerLevel,
        rank: data.soloRankTier === "Unranked" ? "Unranked" : `${data.soloRankTier.charAt(0)}${data.soloRankTier.slice(1).toLowerCase()} ${data.soloRankDivision ?? ""} · ${data.soloLeaguePoints} LP`,
        puuid: data.puuid,
      });
      setForm((f) => ({ ...f, summonerName: data.summonerName }));
    } catch (error) {
      const desc = describeRiotError(error);
      // Without the Riot API, the League client can still confirm the account exists on this region
      if (window.api?.lcuLookupSummoner && lcu.isConnected && lcu.status.region === form.region) {
        try {
          const [gameName, tagLine = ""] = form.summonerName.trim().split("#");
          const lookup = await window.api.lcuLookupSummoner({ gameName: gameName.trim(), tagLine: tagLine.trim() });
          if (lookup.summoner) {
            setPreview({
              name: lookup.summoner.riotId,
              iconUrl: getProfileIconUrl(lookup.summoner.profileIconId),
              level: lookup.summoner.summonerLevel,
              rank: "Found through the League client",
              puuid: lookup.summoner.puuid,
              fromClient: true,
            });
            setForm((f) => ({ ...f, summonerName: lookup.summoner!.riotId }));
            return;
          }
        } catch (lookupError) {
          console.warn("[account-dialog] client lookup failed:", lookupError);
        }
      }
      setPreview(null);
      toast({ title: desc.title, description: desc.description, variant: "destructive" });
    } finally {
      setChecking(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    const now = new Date().toISOString();
    const summonerName = form.summonerName.trim();
    const previewPuuid = preview && preview.name.toLowerCase() === summonerName.toLowerCase() ? preview.puuid : undefined;
    const keepsIdentity = !!account && account.summonerName.toLowerCase() === summonerName.toLowerCase() && account.region === form.region;
    const saved: Account = {
      ...(account ?? { rankTier: "Unranked", gamesCount: 0, createdAt: now }),
      id: account?.id ?? crypto.randomUUID(),
      summonerName,
      accountName: form.accountName.trim(),
      region: form.region,
      login: form.login.trim(),
      password: form.password,
      notes: form.notes.trim() || undefined,
      tags: form.tags,
      preferredAvailability: form.preferredAvailability || undefined,
      updatedAt: now,
      rankTier: account?.rankTier ?? "Unranked",
      gamesCount: account?.gamesCount ?? 0,
      createdAt: account?.createdAt ?? now,
      // A changed Riot ID or region invalidates the stored ids
      puuid: keepsIdentity ? account?.puuid : preview?.fromClient ? undefined : previewPuuid,
      lcuPuuid: keepsIdentity ? account?.lcuPuuid : preview?.fromClient ? previewPuuid : undefined,
    };
    if (preview && !account && preview.iconUrl) saved.iconUrl = preview.iconUrl;
    if (preview && !account && preview.level) saved.summonerLevel = preview.level;
    setSaving(true);
    try {
      await onSave(saved);
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="font-display">{account ? "Edit account" : "Add an account"}</DialogTitle>
          <DialogDescription>
            {account ? "Credentials stay encrypted on this machine." : "Rank, level and icon are fetched from the Riot API after saving."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5" autoComplete="off">
          {/* Identity */}
          <section className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
              <div className="space-y-1.5">
                <Label htmlFor="summonerName">Riot ID</Label>
                <div className="flex gap-2">
                  <Input
                    id="summonerName"
                    value={form.summonerName}
                    onChange={(e) => setForm((f) => ({ ...f, summonerName: e.target.value }))}
                    placeholder="Name#TAG"
                    required
                    autoFocus={!account}
                    spellCheck={false}
                  />
                  <Button type="button" variant="outline" onClick={handleCheck} disabled={checking || !form.summonerName.trim()} title="Look the account up on the Riot API">
                    {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                    Check
                  </Button>
                </div>
                {!riotIdValid && form.summonerName.length > 0 && <p className="text-xs text-warning">Use the name#tag format, e.g. Faker#KR1.</p>}
                {clientSummoner && !account && !clientMatchesForm && (
                  <button type="button" onClick={useClientAccount} className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline">
                    <MonitorCog className="h-3.5 w-3.5" />
                    Use the signed-in account ({clientSummoner.riotId})
                  </button>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="region">Region</Label>
                <Select value={form.region} onValueChange={(v) => setForm((f) => ({ ...f, region: v as Region }))}>
                  <SelectTrigger id="region">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {REGIONS.map((r) => (
                      <SelectItem key={r} value={r}>
                        {r}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {preview && (
              <div className="flex items-center gap-3 rounded-lg border border-win/30 bg-win/10 px-3 py-2 text-sm">
                {preview.iconUrl ? <img src={preview.iconUrl} alt="" className="h-9 w-9 rounded-full border border-border" /> : <span className="h-9 w-9 rounded-full border border-border bg-elevated" aria-hidden />}
                <div className="min-w-0 leading-tight">
                  <div className="truncate font-medium">{preview.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {preview.level ? `Level ${preview.level} · ` : ""}
                    {preview.rank}
                  </div>
                </div>
                <span className="ml-auto text-xs font-medium text-win">Found</span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="accountName">Label</Label>
              <Input id="accountName" value={form.accountName} onChange={(e) => setForm((f) => ({ ...f, accountName: e.target.value }))} placeholder="Main, Smurf, Duo account…" />
            </div>
          </section>

          {/* Credentials */}
          <section className="space-y-3 rounded-lg border border-border bg-background/40 p-3">
            <p className="eyebrow">Riot client credentials</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="login">Username</Label>
                <Input id="login" value={form.login} onChange={(e) => setForm((f) => ({ ...f, login: e.target.value }))} required autoComplete="off" spellCheck={false} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    value={form.password}
                    onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                    required
                    autoComplete="new-password"
                    className="pr-10"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute right-1 top-1 h-8 w-8 text-muted-foreground"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">Used only by one-click login. Encrypted with a key tied to this computer.</p>
            <div className="grid gap-1.5 sm:grid-cols-[1fr_200px] sm:items-center">
              <div>
                <Label htmlFor="preferredAvailability">Status after login</Label>
                <p className="text-xs text-muted-foreground">Applied to the client once a one-click login of this account is confirmed.</p>
              </div>
              <Select value={form.preferredAvailability || KEEP_STATUS} onValueChange={(v) => setForm((f) => ({ ...f, preferredAvailability: v === KEEP_STATUS ? "" : (v as Availability) }))}>
                <SelectTrigger id="preferredAvailability">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={KEEP_STATUS}>Keep the client's status</SelectItem>
                  {(Object.keys(AVAILABILITY_LABEL) as Availability[]).map((key) => (
                    <SelectItem key={key} value={key}>
                      {AVAILABILITY_LABEL[key]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </section>

          {/* Tags & notes */}
          <section className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="tags">Tags</Label>
              <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border border-input bg-background px-2 py-1.5 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background">
                {form.tags.map((tag) => (
                  <TagBadge key={tag} tag={tag} onRemove={() => setForm((f) => ({ ...f, tags: f.tags.filter((t) => t !== tag) }))} />
                ))}
                <input
                  id="tags"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={onTagKeyDown}
                  onBlur={() => addTag(tagInput)}
                  placeholder={form.tags.length === 0 ? "Add a tag and press Enter" : ""}
                  className="min-w-[120px] flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                />
              </div>
              {suggestions.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span>Suggestions:</span>
                  {suggestions.map((tag) => (
                    <button key={tag} type="button" onClick={() => addTag(tag)} className="rounded-md border border-border px-1.5 py-0.5 hover:border-primary hover:text-foreground">
                      {tag}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="notes">Notes</Label>
              <Textarea id="notes" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Email used, security answers, who else uses it…" rows={3} />
            </div>
          </section>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {account ? "Save changes" : "Add account"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
