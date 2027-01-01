"use client"

import {
  classifyPlanChangeDetails,
  formatShortOrderId,
  formatVpogledCountSI,
  getAllPlanChangeSpecs,
  getPlanChangeSpec,
} from "@itservant/mod-ops"
import {
  Building2,
  Check,
  Copy,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileCheck,
  Image as ImageIcon,
  Key,
  KeyRound,
  Landmark,
  Layers,
  LogOut,
  Mail,
  Pencil,
  ShieldAlert,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from "lucide-react"
import Image from "next/image"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useRef, useState } from "react"

import {
  CompanyAutocomplete,
  type CompanyCandidate,
} from "@/components/billing/CompanyAutocomplete"
import { MarcomFooter } from "@/components/elementary/MarcomFooter"
import { MarcomHeader } from "@/components/elementary/MarcomHeader"
import {
  canCreateApiKeys,
  formatGroupedRfReference,
  isAbandonedPendingCardOrder,
} from "@/lib/account-entitlements"
import { trackUmamiEvent } from "@/lib/analytics"
import { authClient, getSessionCSR } from "@/lib/auth-client"
import {
  formatAreaM2,
  formatDateSI,
  formatDateTimeSI,
  formatEur,
} from "@/lib/format-si"
import { Link } from "@/lib/navigation"

interface PlanOption {
  sku: string
  nameSl: string
  monthlyEur: number
  annualMonthlyEur: number
  quotaLabelSl: string
}

interface WorkspaceOrder {
  orderId: string
  sku?: string | null
  productName?: string | null
  parcelEid: string | null
  paymentMethod: string
  paymentState: string
  amountEur?: number | null
  paymentReferenceRf?: string | null
  dueDate?: string | null
  invoiceNumber?: string | null
  billingSnapshot?: null | {
    billingMode?: string
    legalName?: string | null
    taxNumber?: string | null
    address?: string | null
    postalCode?: string | null
    city?: string | null
  }
  isTestMode?: boolean
  createdAt: string
  koId?: number
  parcelNumber?: string
}

interface SavedCompanyItem {
  linkId: string
  companyId: string
  isDefault: boolean
  legalName: string
  taxNumber: string
  address: string | null
  postalCode: string | null
  city: string | null
  isVatPayer: boolean
}

interface SavedParcel {
  eid: string
  koId: number
  koName: string
  parcelNumber: string
  municipality: string
  areaOfficialM2: number
}

interface SavedMergedGroup {
  ko: string
  parcels: string[]
  areaM2: number
  savedAt: string
}

interface ApiKeyItem {
  id: string
  label: string
  prefix: string
  createdAt: string
  requestCount: number
  revoked: boolean
}

interface WorkspaceCreditPack {
  id: string
  sku: string
  creditsTotal: number
  creditsRemaining: number
  expiresAt: string | null
}

interface WorkspacePlan {
  code: string
  tier: "free" | "pro" | "pro_plus" | "studio"
  nameSl: string
  monthlyLimit: number
  monthlyUsed: number
  seatsLimit: number
  subscriptionStatus: string | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  hasStripeCustomer: boolean
  pendingSku?: string | null
  scheduledChangeAt?: string | null
}

interface PartnerBrandState {
  mode: "co_brand" | "white_label"
  displayName: string
  subtitle: string | null
  footerContact: string | null
  accentHex: string
  hasLogo: boolean
  logoPreviewUrl: string | null
}

interface WorkspaceCompany {
  companyId: string
  legalName: string
  role: "owner" | "admin" | "moderator" | "member" | "manager"
  seatsLimit: number
  seatsUsed: number
  tier: "free" | "pro" | "pro_plus" | "studio"
  members: {
    id: string
    email: string
    role: string
    status: string
  }[]
}

type TeamRole = "owner" | "admin" | "moderator" | "member"
type AssignableTeamRole = "admin" | "moderator" | "member"

function normalizeTeamRole(role: string): TeamRole {
  if (role === "owner") return "owner"
  if (role === "admin" || role === "manager") return "admin"
  if (role === "moderator") return "moderator"

  return "member"
}

function formatTeamRoleSl(role: string): string {
  const norm = normalizeTeamRole(role)
  if (norm === "owner") return "Lastnik"
  if (norm === "admin") return "Administrator"
  if (norm === "moderator") return "Moderator"

  return "Član"
}

const STORAGE_PARCELS_KEY = "gp_workspace_parcels_v1"
const STORAGE_MERGED_GROUPS_KEY = "gp_workspace_merged_groups_v1"

export function RacunClient({
  initialPlan,
  initialBilling,
  initialSignedIn = false,
  initialUserEmail = null,
  checkoutSuccess = false,
  checkoutPending = false,
  checkoutOrderId = null,
  planOptions,
}: {
  readonly initialPlan: string | null
  readonly initialBilling: "monthly" | "annual"
  readonly initialSignedIn?: boolean
  readonly initialUserEmail?: string | null
  readonly checkoutSuccess?: boolean
  readonly checkoutPending?: boolean
  readonly checkoutOrderId?: string | null
  readonly planOptions: readonly PlanOption[]
}) {
  const router = useRouter()
  const inviteAcceptedRef = useRef(false)
  const [signedIn, setSignedIn] = useState(initialSignedIn)
  const [userEmail, setUserEmail] = useState<string | null>(initialUserEmail)
  const [inviteBanner, setInviteBanner] = useState<null | {
    tone: "success" | "warn"
    text: string
  }>(null)
  const [loginEmail, setLoginEmail] = useState("")
  const [loginPassword, setLoginPassword] = useState("")
  const [authBusy, setAuthBusy] = useState(false)
  const [authMessage, setAuthMessage] = useState<string | null>(null)
  const [authMessageTone, setAuthMessageTone] = useState<"success" | "warn">(
    "warn"
  )
  const [magicLinkEmail, setMagicLinkEmail] = useState("")
  const [magicLinkBusy, setMagicLinkBusy] = useState(false)
  const [authTab, setAuthTab] = useState<"magic" | "password">("magic")
  const [hasPassword, setHasPassword] = useState(false)
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null)
  const [passwordBusy, setPasswordBusy] = useState(false)
  const [currentPassword, setCurrentPassword] = useState("")
  const [showCurrentPassword, setShowCurrentPassword] = useState(false)
  const [newPassword, setNewPassword] = useState("")
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [planChangeOpen, setPlanChangeOpen] = useState(false)
  const [planSwitchOpen, setPlanSwitchOpen] = useState(false)
  const [selectedSwitchSku, setSelectedSwitchSku] = useState<string>("")
  const [company, setCompany] = useState<WorkspaceCompany | null>(null)
  const [inviteEmail, setInviteEmail] = useState("")
  const [inviteRole, setInviteRole] = useState<AssignableTeamRole>("member")
  const [teamBusy, setTeamBusy] = useState(false)
  const [teamMessage, setTeamMessage] = useState<string | null>(null)

  const callerTeamRole = company ? normalizeTeamRole(company.role) : null
  const isNonOwnerMember = Boolean(company && callerTeamRole !== "owner")
  const canManageBilling = !isNonOwnerMember
  const canManageTeam = callerTeamRole === "owner" || callerTeamRole === "admin"

  const handleSendMagicLink = async () => {
    const clean = (magicLinkEmail || loginEmail).trim()
    if (!clean || !clean.includes("@")) {
      setAuthMessageTone("warn")
      setAuthMessage(
        "Vnesite e-poštni naslov, uporabljen pri naročilu, za pošiljanje povezave za prijavo."
      )

      return
    }
    setMagicLinkBusy(true)
    setAuthMessage(null)
    try {
      const api = authClient as unknown as {
        signIn?: {
          magicLink?: (opts: {
            email: string
            callbackURL?: string
          }) => Promise<{ error?: { message?: string } }>
        }
      }
      const res = await api.signIn?.magicLink?.({
        email: clean,
        callbackURL: "/racun",
      })
      if (res?.error) {
        setAuthMessageTone("warn")
        setAuthMessage(
          res.error.message ??
            "Pošiljanje čarobne povezave ni uspelo. Poskusite znova."
        )
      } else {
        setAuthMessageTone("success")
        setAuthMessage(
          `Povezava za enoklik prijavo je bila poslana na ${clean}. Preverite e-poštni predal.`
        )
      }
    } catch {
      setAuthMessageTone("warn")
      setAuthMessage("Pošiljanje čarobne povezave ni uspelo.")
    } finally {
      setMagicLinkBusy(false)
    }
  }

  const [orders, setOrders] = useState<WorkspaceOrder[]>([])
  const [pendingPlan, setPendingPlan] = useState<null | {
    orderId: string
    sku: string
    productName: string
    paymentState: string
    paymentMethod: string
    createdAt: string
  }>(null)
  const [savedParcels, setSavedParcels] = useState<SavedParcel[]>(() => {
    if (typeof window === "undefined") return []
    try {
      const raw = localStorage.getItem(STORAGE_PARCELS_KEY)

      return raw ? (JSON.parse(raw) as SavedParcel[]) : []
    } catch {
      return []
    }
  })
  const [mergedGroups] = useState<SavedMergedGroup[]>(() => {
    if (typeof window === "undefined") return []
    try {
      const raw = localStorage.getItem(STORAGE_MERGED_GROUPS_KEY)

      return raw ? (JSON.parse(raw) as SavedMergedGroup[]) : []
    } catch {
      return []
    }
  })

  const [selectedPlanSku, setSelectedPlanSku] = useState<string>(
    initialPlan && planOptions.some((p) => p.sku === initialPlan)
      ? initialPlan
      : "b2b_pro_monthly"
  )
  const [billingCycle, setBillingCycle] = useState<"monthly" | "annual">(
    initialBilling
  )
  const [companyId, setCompanyId] = useState<string | null>(null)
  const [companyName, setCompanyName] = useState("")
  const [taxNumber, setTaxNumber] = useState("")
  const [companyAddress, setCompanyAddress] = useState("")
  const [companyPostalCode, setCompanyPostalCode] = useState("")
  const [companyCity, setCompanyCity] = useState("")
  const [planBusy, setPlanBusy] = useState(false)
  const [planError, setPlanError] = useState<string | null>(null)
  const [planResult, setPlanResult] = useState<string | null>(null)
  const [activePlan, setActivePlan] = useState<WorkspacePlan>({
    code: "free",
    tier: "free",
    nameSl: "Brezplačni",
    monthlyLimit: 0,
    monthlyUsed: 0,
    seatsLimit: 1,
    subscriptionStatus: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    hasStripeCustomer: false,
  })
  const [subActionBusy, setSubActionBusy] = useState(false)
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false)
  const [billingCompanyId, setBillingCompanyId] = useState<string | null>(null)
  const [creditPacks, setCreditPacks] = useState<WorkspaceCreditPack[]>([])

  const [brandState, setBrandState] = useState<PartnerBrandState | null>(null)
  const [brandDisplayName, setBrandDisplayName] = useState("")
  const [brandSubtitle, setBrandSubtitle] = useState("")
  const [brandFooterContact, setBrandFooterContact] = useState("")
  const [brandAccentHex, setBrandAccentHex] = useState("#B4532A")
  const [brandMode, setBrandMode] = useState<"co_brand" | "white_label">(
    "co_brand"
  )
  const [brandLogoFile, setBrandLogoFile] = useState<File | null>(null)
  const brandLogoPreviewLocal = useMemo(
    () => (brandLogoFile ? URL.createObjectURL(brandLogoFile) : null),
    [brandLogoFile]
  )
  const [brandBusy, setBrandBusy] = useState(false)
  const [brandMessage, setBrandMessage] = useState<string | null>(null)

  const [gdprModalOpen, setGdprModalOpen] = useState(false)
  const [gdprConfirmText, setGdprConfirmText] = useState("")
  const [gdprBusy, setGdprBusy] = useState(false)
  const [gdprError, setGdprError] = useState<string | null>(null)

  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([])
  const [newKeyLabel, setNewKeyLabel] = useState("")
  const [apiKeyError, setApiKeyError] = useState<string | null>(null)
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState(false)

  const [savedCompanies, setSavedCompanies] = useState<SavedCompanyItem[]>([])
  const [newCompName, setNewCompName] = useState("")
  const [newCompTax, setNewCompTax] = useState("")
  const [newCompAddress, setNewCompAddress] = useState("")
  const [newCompPostal, setNewCompPostal] = useState("")
  const [newCompCity, setNewCompCity] = useState("")
  const [companyBusy, setCompanyBusy] = useState(false)
  const [companyMsg, setCompanyMsg] = useState<string | null>(null)

  const [editingOrderId, setEditingOrderId] = useState<string | null>(null)
  const [editBillingMode, setEditBillingMode] = useState<
    "personal" | "company"
  >("company")
  const [editBillingName, setEditBillingName] = useState("")
  const [editBillingTax, setEditBillingTax] = useState("")
  const [editBillingBusy, setEditBillingBusy] = useState(false)
  const [editBillingMsg, setEditBillingMsg] = useState<string | null>(null)

  const loadWorkspace = async () => {
    try {
      let sessionEmail: string | null = null
      try {
        const sessionRes = await getSessionCSR()
        sessionEmail = sessionRes.data?.user?.email ?? null
      } catch {
        sessionEmail = null
      }
      const [wsRes, keysRes, compRes] = await Promise.all([
        fetch("/api/account/workspace"),
        fetch("/api/account/api-keys"),
        fetch("/api/account/companies"),
      ])
      if (wsRes.ok) {
        const wsData = (await wsRes.json()) as {
          signedIn?: boolean
          hasPassword?: boolean
          user?: null | { email?: string | null }
          plan?: WorkspacePlan
          pendingPlan?: null | {
            orderId: string
            sku: string
            productName: string
            paymentState: string
            paymentMethod: string
            createdAt: string
          }
          brand?: PartnerBrandState | null
          company?: WorkspaceCompany | null
          billingCompanyId?: string | null
          creditPacks?: WorkspaceCreditPack[]
          orders?: WorkspaceOrder[]
        }
        setSignedIn(Boolean(wsData.signedIn || sessionEmail))
        if (typeof wsData.hasPassword === "boolean") {
          setHasPassword(wsData.hasPassword)
        }
        setUserEmail(sessionEmail ?? wsData.user?.email ?? null)
        setOrders(wsData.orders ?? [])
        setPendingPlan(wsData.pendingPlan ?? null)
        setCompany(wsData.company ?? null)
        setBillingCompanyId(wsData.billingCompanyId ?? null)
        setCreditPacks(wsData.creditPacks ?? [])
        if (wsData.plan) {
          setActivePlan(wsData.plan)
        }
        if (wsData.brand) {
          setBrandState(wsData.brand)
          setBrandDisplayName(wsData.brand.displayName)
          setBrandSubtitle(wsData.brand.subtitle ?? "")
          setBrandFooterContact(wsData.brand.footerContact ?? "")
          setBrandAccentHex(wsData.brand.accentHex)
          setBrandMode(wsData.brand.mode)
        }
      }
      if (keysRes.ok) {
        const keysData = (await keysRes.json()) as { keys?: ApiKeyItem[] }
        setApiKeys(keysData.keys ?? [])
      }
      if (compRes.ok) {
        const compData = (await compRes.json()) as {
          companies?: SavedCompanyItem[]
        }
        const loadedCompanies = compData.companies ?? []
        setSavedCompanies(loadedCompanies)
        const defaultComp =
          loadedCompanies.find((c) => c.isDefault) ?? loadedCompanies[0]
        if (defaultComp) {
          setCompanyId((prev) => prev ?? defaultComp.companyId)
          setCompanyName((prev) => prev || defaultComp.legalName)
          setTaxNumber(
            (prev) =>
              prev ||
              (defaultComp.isVatPayer
                ? `SI${defaultComp.taxNumber}`
                : defaultComp.taxNumber)
          )
          setCompanyAddress((prev) => prev || defaultComp.address || "")
          setCompanyPostalCode((prev) => prev || defaultComp.postalCode || "")
          setCompanyCity((prev) => prev || defaultComp.city || "")
        }
      }
    } catch {
      // Ignore network errors during initial load
    }
  }

  useEffect(() => {
    async function init() {
      await loadWorkspace()
      try {
        const spRes = await fetch("/api/account/saved-parcels")
        if (spRes.ok) {
          const spData = (await spRes.json()) as {
            items?: {
              parcelEid?: string
              koId: number
              parcelNumber: string
              koName?: string | null
              municipality?: string | null
              areaM2?: number | null
            }[]
          }
          if (Array.isArray(spData.items) && spData.items.length > 0) {
            setSavedParcels((prev) => {
              const map = new Map<string, SavedParcel>()
              for (const p of prev) {
                map.set(`${String(p.koId)}:${p.parcelNumber}`, p)
              }
              for (const p of spData.items ?? []) {
                const key = `${String(p.koId)}:${p.parcelNumber}`
                if (!map.has(key)) {
                  map.set(key, {
                    eid: p.parcelEid ?? `${String(p.koId)}-${p.parcelNumber}`,
                    koId: p.koId,
                    koName: p.koName ?? "",
                    parcelNumber: p.parcelNumber,
                    municipality: p.municipality ?? "",
                    areaOfficialM2: p.areaM2 ?? 0,
                  })
                }
              }
              const merged = Array.from(map.values())
              try {
                localStorage.setItem(
                  STORAGE_PARCELS_KEY,
                  JSON.stringify(merged)
                )
              } catch {
                // ignore storage errors
              }

              return merged
            })
          }
        }
      } catch {
        // ignore network errors
      }
    }
    init()
  }, [])

  useEffect(() => {
    if (!signedIn || inviteAcceptedRef.current) return
    if (typeof window === "undefined") return
    const params = new URLSearchParams(window.location.search)
    const token = params.get("invite")?.trim()
    if (!token) return
    inviteAcceptedRef.current = true

    void (async () => {
      try {
        const res = await fetch("/api/account/company/members/accept", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token }),
        })
        const data = (await res.json()) as {
          ok?: boolean
          role?: string
          error?: string
        }
        if (res.ok && data.ok) {
          setInviteBanner({
            tone: "success",
            text: `Povabilo sprejeto. Zdaj ste član podjetja z vlogo ${formatTeamRoleSl(data.role ?? "member")}.`,
          })
          await loadWorkspace()
        } else {
          setInviteBanner({
            tone: "warn",
            text:
              data.error ??
              "Sprejem povabila ni uspel. Preverite povezavo ali se prijavite s povabljenim e-poštnim naslovom.",
          })
        }
      } catch {
        setInviteBanner({
          tone: "warn",
          text: "Omrežna napaka pri sprejemu povabila.",
        })
      } finally {
        params.delete("invite")
        const qs = params.toString()
        const cleanUrl = qs
          ? `${window.location.pathname}?${qs}`
          : window.location.pathname
        // eslint-disable-next-line unicorn/no-unsafe-string-replacement
        router.replace(cleanUrl, { scroll: false })
      }
    })()
  }, [signedIn, router])

  useEffect(() => {
    if (!brandLogoPreviewLocal) return

    return () => {
      URL.revokeObjectURL(brandLogoPreviewLocal)
    }
  }, [brandLogoPreviewLocal])

  // Poll the verified return endpoint while a card checkout is still pending,
  // then refresh the plan card without a manual reload (blueprint §2.3).
  useEffect(() => {
    if (!checkoutOrderId) return
    let attempts = 0
    const timer = setInterval(() => {
      attempts += 1
      void (async () => {
        try {
          const res = await fetch(
            `/api/checkout/status?order=${encodeURIComponent(checkoutOrderId)}`,
            { cache: "no-store" }
          )
          if (!res.ok) return
          const json = (await res.json()) as { paid?: boolean }
          if (json.paid) {
            clearInterval(timer)
            void loadWorkspace()
          }
        } catch {
          // Transient; keep polling
        }
      })()
      if (attempts >= 24) clearInterval(timer)
    }, 5000)

    return () => clearInterval(timer)
  }, [checkoutOrderId])

  const handlePasskeySignIn = async () => {
    setAuthBusy(true)
    setAuthMessage(null)
    try {
      const maybePasskey = (
        authClient as unknown as {
          signIn?: {
            passkey?: () => Promise<{ error?: { message?: string } }>
          }
        }
      ).signIn?.passkey
      if (typeof maybePasskey === "function") {
        const res = await maybePasskey()
        if (!res?.error) {
          await loadWorkspace()
          setAuthMessage("Prijava s ključem Passkey uspešna.")

          return
        }
      }
      setAuthMessage(
        "Ključ Passkey še ni registriran za to napravo. Prijavite se z e-poštnim naslovom spodaj."
      )
    } catch {
      setAuthMessage(
        "Prijava s ključem Passkey ni uspela. Uporabite prijavo z e-pošto."
      )
    } finally {
      setAuthBusy(false)
    }
  }

  const handleAddPasskey = async () => {
    setAuthBusy(true)
    setAuthMessage(null)
    try {
      const passkeyApi = (
        authClient as unknown as {
          passkey?: {
            addPasskey?: (opts?: {
              name?: string
            }) => Promise<{ error?: { message?: string } }>
          }
        }
      ).passkey
      if (typeof passkeyApi?.addPasskey === "function") {
        const res = await passkeyApi.addPasskey({ name: "geopodatki.si" })
        if (!res?.error) {
          setAuthMessage("Ključ Passkey je uspešno dodan.")

          return
        }
      }
      setAuthMessage("Dodajanje ključa Passkey v tem brskalniku ni uspelo.")
    } catch {
      setAuthMessage("Dodajanje ključa Passkey ni uspelo.")
    } finally {
      setAuthBusy(false)
    }
  }

  const handleOpenBillingPortal = async () => {
    setSubActionBusy(true)
    setPlanError(null)
    try {
      const res = await fetch("/api/account/billing-portal", { method: "POST" })
      const data = (await res.json()) as { url?: string; error?: string }
      if (!res.ok || !data.url) {
        setPlanError(data.error ?? "Portala Stripe ni bilo mogoče odpreti.")

        return
      }
      window.location.assign(data.url)
    } catch {
      setPlanError("Omrežna napaka pri odpiranju portala Stripe.")
    } finally {
      setSubActionBusy(false)
    }
  }

  const handleSwitchSubscription = async (targetSku: string) => {
    setSubActionBusy(true)
    setPlanError(null)
    setPlanResult(null)
    try {
      const res = await fetch("/api/account/subscription/change", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ targetSku }),
      })
      const data = (await res.json()) as {
        ok?: boolean
        changeType?: "upgrade" | "downgrade"
        effectiveAt?: string | null
        message?: string
        error?: string
      }
      if (!res.ok || !data.ok) {
        setPlanError(data.error ?? "Sprememba paketa ni uspela.")

        return
      }
      const effectiveSuffix =
        data.changeType === "downgrade" && data.effectiveAt
          ? ` (velja od ${formatDateSI(data.effectiveAt)})`
          : ""
      setPlanResult(
        (data.message ?? "Paket je bil uspešno posodobljen.") + effectiveSuffix
      )
      setPlanSwitchOpen(false)
      setSelectedSwitchSku("")
      await loadWorkspace()
    } catch {
      setPlanError("Omrežna napaka pri spremembi paketa.")
    } finally {
      setSubActionBusy(false)
    }
  }

  const handleCancelSubscription = async () => {
    setSubActionBusy(true)
    setPlanError(null)
    setPlanResult(null)
    try {
      const res = await fetch("/api/account/subscription/cancel", {
        method: "POST",
      })
      const data = (await res.json()) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        setPlanError(data.error ?? "Preklic naročnine ni uspel.")

        return
      }
      setPlanResult(
        "Naročnina bo preklicana ob koncu trenutnega obračunskega obdobja."
      )
      setCancelConfirmOpen(false)
      await loadWorkspace()
    } catch {
      setPlanError("Omrežna napaka pri preklicu naročnine.")
    } finally {
      setSubActionBusy(false)
    }
  }

  const handleSaveBrand = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!brandDisplayName.trim()) {
      setBrandMessage("Vnesite naziv podjetja na naslovnici.")

      return
    }
    setBrandBusy(true)
    setBrandMessage(null)
    try {
      const fd = new FormData()
      fd.set("displayName", brandDisplayName.trim())
      if (brandSubtitle.trim()) fd.set("subtitle", brandSubtitle.trim())
      if (brandFooterContact.trim()) {
        fd.set("footerContact", brandFooterContact.trim())
      }
      fd.set("accentHex", brandAccentHex)
      fd.set("mode", brandMode)
      if (brandLogoFile) {
        fd.set("logo", brandLogoFile)
      }
      const res = await fetch("/api/account/brand", {
        method: "POST",
        body: fd,
      })
      const data = (await res.json()) as {
        brand?: PartnerBrandState
        error?: string
      }
      if (!res.ok || !data.brand) {
        setBrandMessage(data.error ?? "Shranjevanje blagovne podobe ni uspelo.")

        return
      }
      setBrandState(data.brand)
      setBrandLogoFile(null)
      setBrandMessage("Blagovna podoba poročil je shranjena.")
    } catch {
      setBrandMessage("Omrežna napaka pri shranjevanju blagovne podobe.")
    } finally {
      setBrandBusy(false)
    }
  }

  const handleDeleteBrand = async () => {
    setBrandBusy(true)
    setBrandMessage(null)
    try {
      const res = await fetch("/api/account/brand", { method: "DELETE" })
      if (res.ok) {
        setBrandState(null)
        setBrandLogoFile(null)
        setBrandMessage("Blagovna podoba in logotip sta odstranjena.")
      }
    } finally {
      setBrandBusy(false)
    }
  }

  const handleDeleteAccount = async () => {
    setGdprBusy(true)
    setGdprError(null)
    try {
      const res = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmText: gdprConfirmText }),
      })
      const data = (await res.json()) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        setGdprError(data.error ?? "Izbris računa ni uspel.")

        return
      }
      setSignedIn(false)
      setUserEmail(null)
      setOrders([])
      setApiKeys([])
      setBrandState(null)
      setGdprModalOpen(false)
      setAuthMessage("Vaš račun in osebni podatki so bili trajno izbrisani.")
    } catch {
      setGdprError("Omrežna napaka pri izbrisu računa.")
    } finally {
      setGdprBusy(false)
    }
  }

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!loginEmail.trim() || !loginPassword.trim()) {
      setAuthMessage(
        "Vnesite e-poštni naslov in geslo ali se prijavite s ključem Passkey."
      )

      return
    }
    if (!loginEmail.trim().includes("@")) {
      setAuthMessage("Vnesite veljaven e-poštni naslov.")

      return
    }
    setAuthBusy(true)
    setAuthMessage(null)

    try {
      const signInFn =
        // Native Better Auth email + password (D8) — the broken Strapi proxy is
        // retired; passwords are backed by core.account via emailAndPassword.
        (
          authClient as unknown as {
            signIn?: {
              email?: (p: {
                email: string
                password: string
              }) => Promise<{ error?: { message?: string } }>
            }
          }
        ).signIn?.email
      if (typeof signInFn === "function") {
        const res = await signInFn({
          email: loginEmail.trim(),
          password: loginPassword,
        })
        if (res?.error) {
          setAuthMessage(
            res.error.message ??
              "Prijava ni uspela. Preverite e-poštni naslov in geslo."
          )

          return
        }
      }

      const sessionRes = await getSessionCSR()
      if (!sessionRes.data?.user) {
        setAuthMessage(
          "Prijava ni uspela. Preverite podatke ali uporabite ključ Passkey."
        )

        return
      }

      setSignedIn(true)
      setUserEmail(sessionRes.data.user.email ?? loginEmail.trim())
      setAuthMessage("Prijava uspešna. Delovni prostor je sinhroniziran.")
      await loadWorkspace()
    } catch {
      setAuthMessage(
        "Prijava ni uspela. Preverite podatke ali uporabite ključ Passkey."
      )
    } finally {
      setAuthBusy(false)
    }
  }

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (newPassword.length < 8) {
      setPasswordMessage("Geslo mora imeti vsaj 8 znakov.")

      return
    }
    setPasswordBusy(true)
    setPasswordMessage(null)
    try {
      const res = await fetch("/api/account/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: hasPassword && currentPassword.trim() ? "change" : "set",
          currentPassword: currentPassword.trim(),
          newPassword,
        }),
      })
      const data = (await res.json()) as { ok?: boolean; error?: string }
      if (res.ok && data.ok) {
        setHasPassword(true)
        setPasswordMessage("Geslo je uspešno shranjeno.")
        setNewPassword("")
        setCurrentPassword("")
      } else {
        setPasswordMessage(
          data.error ?? "Sprememba gesla ni uspela. Poskusite znova."
        )
      }
    } catch {
      setPasswordMessage("Omrežna napaka pri spremembi gesla.")
    } finally {
      setPasswordBusy(false)
    }
  }

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!company) return
    if (!inviteEmail.trim() || !inviteEmail.trim().includes("@")) {
      setTeamMessage("Vnesite veljaven e-poštni naslov sodelavca.")

      return
    }
    setTeamBusy(true)
    setTeamMessage(null)
    try {
      const res = await fetch("/api/account/company/members", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          companyId: company.companyId,
          email: inviteEmail.trim(),
          role: inviteRole,
        }),
      })
      const data = (await res.json()) as {
        ok?: boolean
        emailSent?: boolean
        error?: string
      }
      if (res.ok && data.ok && data.emailSent === true) {
        setTeamMessage("Povabilo je poslano.")
        setInviteEmail("")
        await loadWorkspace()
      } else {
        setTeamMessage(
          data.error ??
            "Povabila ni bilo mogoče poslati po e-pošti. Poskusite znova."
        )
      }
    } catch {
      setTeamMessage("Omrežna napaka pri pošiljanju povabila.")
    } finally {
      setTeamBusy(false)
    }
  }

  const handleSetMemberRole = async (
    memberId: string,
    role: "admin" | "moderator" | "member"
  ) => {
    if (!company) return
    setTeamBusy(true)
    setTeamMessage(null)
    try {
      const res = await fetch("/api/account/company/members", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "set_role",
          companyId: company.companyId,
          memberId,
          role,
        }),
      })
      const data = (await res.json()) as { ok?: boolean; error?: string }
      if (res.ok && data.ok) {
        setTeamMessage(
          `Vloga člana je spremenjena v ${formatTeamRoleSl(role)}.`
        )
        await loadWorkspace()
      } else {
        setTeamMessage(data.error ?? "Sprememba vloge ni uspela.")
      }
    } catch {
      setTeamMessage("Omrežna napaka pri spremembi vloge.")
    } finally {
      setTeamBusy(false)
    }
  }

  const handleRevokeMember = async (memberId: string) => {
    if (!company) return
    setTeamBusy(true)
    setTeamMessage(null)
    try {
      const res = await fetch("/api/account/company/members", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          companyId: company.companyId,
          memberId,
        }),
      })
      const data = (await res.json()) as { ok?: boolean; error?: string }
      if (res.ok && data.ok) {
        setTeamMessage("Član je odstranjen iz podjetja.")
        await loadWorkspace()
      } else {
        setTeamMessage(data.error ?? "Odstranitev ni uspela.")
      }
    } catch {
      setTeamMessage("Omrežna napaka pri odstranitvi člana.")
    } finally {
      setTeamBusy(false)
    }
  }

  const handleSignOut = async () => {
    try {
      await authClient.signOut()
    } catch {
      // Ignore Better Auth signout error
    }
    try {
      await fetch("/api/account/workspace", { method: "DELETE" })
    } catch {
      // Ignore cookie clear error
    }
    setSignedIn(false)
    setUserEmail(null)
    setOrders([])
    setApiKeys([])
    setAuthMessage("Uspešno ste se odjavili.")
  }

  const handleActivatePlan = async (
    paymentMethod: "card" | "bank_transfer"
  ) => {
    setPlanBusy(true)
    setPlanError(null)
    setPlanResult(null)
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sku: selectedPlanSku,
          paymentMethod,
          billingCycle,
          buyerEmail: userEmail ?? (loginEmail.trim() || undefined),
          companyId: companyId ?? undefined,
          companyName: companyName.trim() || undefined,
          taxNumber: taxNumber.trim() || undefined,
          companyAddress: companyAddress.trim() || undefined,
          companyPostalCode: companyPostalCode.trim() || undefined,
          companyCity: companyCity.trim() || undefined,
        }),
      })
      const data = (await res.json()) as {
        orderId?: string
        checkoutUrl?: string
        message?: string
        upn?: { reference: string; termDays: number }
        error?: string
      }
      if (!res.ok) {
        setPlanError(
          data.error ??
            "Zahteve za naročnino ni bilo mogoče obdelati. Pišite nam na podpora@geopodatki.si."
        )

        return
      }
      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl)

        return
      }
      if (data.upn) {
        setPlanResult(
          `Predračun za SEPA nakazilo na račun podjetja pripravljen. Referenca: ${data.upn.reference}, rok plačila ${String(data.upn.termDays)} dni.`
        )
      } else {
        setPlanResult(
          data.message ??
            `Zahteva za paket je zabeležena (${data.orderId?.slice(0, 8) ?? ""}).`
        )
      }
    } catch {
      setPlanError(
        "Napaka pri povezavi s plačilnim sistemom. Poskusite znova ali nam pišite na podpora@geopodatki.si."
      )
    } finally {
      setPlanBusy(false)
    }
  }

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newKeyLabel.trim()) return
    setApiKeyError(null)
    const res = await fetch("/api/account/api-keys", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ label: newKeyLabel.trim() }),
    })
    if (res.ok) {
      const data = (await res.json()) as {
        key: ApiKeyItem
        rawKey: string
      }
      setCreatedRawKey(data.rawKey)
      setCopiedKey(false)
      setApiKeys((prev) => [data.key, ...prev])
      setNewKeyLabel("")
    } else {
      let errMessage = "Ustvarjanje API ključa ni uspelo."
      try {
        const errData = (await res.json()) as null | { error?: string }
        if (errData?.error) {
          errMessage = errData.error
        }
      } catch {
        // Non-JSON response
      }
      setApiKeyError(errMessage)
    }
  }

  const handleRevokeApiKey = async (id: string) => {
    const res = await fetch("/api/account/api-keys", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
    })
    if (res.ok) {
      setApiKeys((prev) =>
        prev.map((k) => (k.id === id ? { ...k, revoked: true } : k))
      )
    }
  }

  const activePlanOption =
    planOptions.find((p) => p.sku === selectedPlanSku) ?? planOptions[0]
  const requestedPlanOption = initialPlan
    ? (planOptions.find((p) => p.sku === initialPlan) ?? null)
    : null

  const effectivePlanPrice =
    activePlanOption &&
    billingCycle === "annual" &&
    activePlanOption.sku !== "b2b_pro_prepaid_6m" &&
    !activePlanOption.sku.startsWith("pack_")
      ? activePlanOption.annualMonthlyEur * 12
      : (activePlanOption?.monthlyEur ?? 49)

  return (
    <div className="flex min-h-screen flex-col bg-[var(--gp-bg)] text-[var(--gp-ink)]">
      <MarcomHeader initialSignedIn={signedIn} />

      <main className="umami-block mx-auto w-full max-w-[1440px] flex-1 space-y-8 px-4 py-10 sm:px-6 lg:px-8">
        {!signedIn ? (
          <section className="mx-auto max-w-lg space-y-5 rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm sm:p-8">
            <div className="space-y-1.5 text-center">
              <h1 className="text-2xl font-bold tracking-tight">Moj račun</h1>
              <p className="text-sm text-[var(--gp-ink-muted)]">
                Prijavite se za dostop do nakupov, shranjenih parcel, naročnine
                in API ključev.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-full border border-[var(--gp-line)] p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setAuthTab("magic")
                }}
                className={`rounded-full px-3 py-1.5 transition ${
                  authTab === "magic"
                    ? "bg-[var(--gp-accent-strong)] text-[var(--gp-accent-contrast)]"
                    : "text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                }`}
              >
                Enoklik prijava (e-pošta)
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab("password")
                }}
                className={`rounded-full px-3 py-1.5 transition ${
                  authTab === "password"
                    ? "bg-[var(--gp-accent-strong)] text-[var(--gp-accent-contrast)]"
                    : "text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                }`}
              >
                E-pošta in geslo
              </button>
            </div>

            {authTab === "magic" ? (
              <div className="space-y-3 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4 text-sm">
                {checkoutSuccess ? (
                  <div className="gp-chip-positive-soft rounded-lg p-3">
                    <p className="font-semibold">
                      Plačilo je uspešno zaključeno!
                    </p>
                    <p className="mt-0.5 text-xs opacity-90">
                      Naročilo{" "}
                      {checkoutOrderId
                        ? `#${checkoutOrderId.slice(0, 8).toUpperCase()} `
                        : ""}
                      je potrjeno. Povezavo za dostop smo poslali na vaš
                      e-poštni naslov.
                    </p>
                  </div>
                ) : checkoutPending ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950">
                    <p className="font-semibold">
                      Potrditev plačila je v obdelavi
                    </p>
                    <p className="mt-0.5 text-xs text-amber-900/90">
                      Naročilo{" "}
                      {checkoutOrderId
                        ? `#${checkoutOrderId.slice(0, 8).toUpperCase()} `
                        : ""}
                      še obdelujemo. Ko bo plačilo potrjeno, boste prejeli
                      e-poštno sporočilo s povezavo za dostop — lahko pa se že
                      zdaj prijavite z e-poštnim naslovom iz nakupa.
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--gp-ink-muted)]">
                    Povezavo za prijavo pošljemo na vaš e-poštni naslov — ni
                    gesel, ni preverjanj. Uporabno, kadar se prijavljate z druge
                    naprave.
                  </p>
                )}
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="email"
                    value={magicLinkEmail}
                    onChange={(e) => {
                      setMagicLinkEmail(e.target.value)
                    }}
                    placeholder="E-poštni naslov"
                    className="min-w-0 flex-1 rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-1.5 text-xs text-[var(--gp-ink)] outline-none focus:border-[var(--gp-accent)]"
                  />
                  <button
                    type="button"
                    disabled={magicLinkBusy}
                    onClick={() => {
                      void handleSendMagicLink()
                    }}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--gp-accent-strong)] px-3 py-1.5 text-xs font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] disabled:opacity-50"
                  >
                    <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                    {magicLinkBusy ? "Pošiljam..." : "Pošlji prijavno povezavo"}
                  </button>
                </div>
              </div>
            ) : null}

            {requestedPlanOption ? (
              <div className="rounded-xl border border-[var(--gp-accent)] bg-[var(--gp-surface-muted)] p-4 text-sm">
                <p className="text-xs font-semibold tracking-wide text-[var(--gp-accent)] uppercase">
                  Prijavite se za aktivacijo izbranega paketa
                </p>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <span className="text-base font-bold text-[var(--gp-ink)]">
                    Paket {requestedPlanOption.nameSl}
                  </span>
                  {(() => {
                    const priceKey =
                      billingCycle === "annual" &&
                      requestedPlanOption.sku !== "b2b_pro_prepaid_6m"
                        ? "annualMonthlyEur"
                        : "monthlyEur"

                    return (
                      <span className="gp-num font-bold text-[var(--gp-ink)]">
                        {formatEur(requestedPlanOption[priceKey])}
                        {requestedPlanOption.sku === "b2b_pro_prepaid_6m"
                          ? " / 6 mes"
                          : " / mesec"}
                      </span>
                    )
                  })()}
                </div>
                {requestedPlanOption.quotaLabelSl ? (
                  <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
                    Vključeno: {requestedPlanOption.quotaLabelSl}
                  </p>
                ) : null}
              </div>
            ) : null}

            <button
              type="button"
              disabled={authBusy}
              onClick={() => {
                handlePasskeySignIn()
              }}
              className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-5 py-2.5 text-sm font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4 text-[var(--gp-accent)]" />
              Prijava s ključem Passkey
            </button>

            {authTab === "password" ? (
              <>
                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-[var(--gp-line)]" />
                  <span className="mx-3 shrink text-xs text-[var(--gp-ink-muted)]">
                    z e-poštnim naslovom in geslom
                  </span>
                  <div className="flex-grow border-t border-[var(--gp-line)]" />
                </div>

                <form
                  noValidate
                  onSubmit={(e) => {
                    handleSignIn(e)
                  }}
                  className="space-y-3"
                >
                  <div>
                    <label
                      htmlFor="racun-email"
                      className="mb-1 block text-xs font-semibold text-[var(--gp-ink)]"
                    >
                      E-poštni naslov
                    </label>
                    <input
                      id="racun-email"
                      type="email"
                      required
                      value={loginEmail}
                      onChange={(e) => {
                        setLoginEmail(e.target.value)
                      }}
                      placeholder="ime@podjetje.si"
                      className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2.5 text-sm outline-none focus:border-[var(--gp-accent)]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="racun-password"
                      className="mb-1 block text-xs font-medium text-[var(--gp-ink-muted)]"
                    >
                      Geslo
                    </label>
                    <input
                      id="racun-password"
                      type="password"
                      required
                      value={loginPassword}
                      onChange={(e) => {
                        setLoginPassword(e.target.value)
                      }}
                      placeholder="••••••••"
                      className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2.5 text-sm outline-none focus:border-[var(--gp-accent)]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={authBusy}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--gp-accent-strong)] px-5 py-2.5 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] disabled:opacity-50"
                  >
                    <Mail className="h-4 w-4" aria-hidden="true" />
                    {authBusy ? "Prijavljam..." : "Prijava z geslom"}
                  </button>
                </form>
              </>
            ) : null}

            {authMessage ? (
              <div
                role="status"
                aria-live="polite"
                className={
                  authMessageTone === "success"
                    ? "gp-chip-positive-soft rounded-xl px-4 py-3 text-center text-xs font-medium"
                    : "rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-center text-xs font-medium text-amber-950"
                }
              >
                {authMessage}
              </div>
            ) : null}
          </section>
        ) : (
          <>
            {/* Top Account Bar */}
            <div className="flex flex-col justify-between gap-4 border-b border-[var(--gp-line)] pb-6 sm:flex-row sm:items-center">
              <div>
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                  Moj račun in delovni prostor
                </h1>
                <p className="mt-1 text-sm text-[var(--gp-ink-muted)]">
                  Upravljajte naročnino, nakupe, shranjene parcele ter API
                  ključe.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-surface)] px-4 py-2 text-sm">
                <UserCheck
                  className="h-4 w-4 text-[var(--gp-status-ok)]"
                  aria-hidden="true"
                />
                <span className="font-medium">{userEmail}</span>
                <span className="rounded-full bg-[var(--gp-surface-muted)] px-2.5 py-0.5 text-xs font-semibold text-[var(--gp-ink-muted)]">
                  {activePlan.nameSl}
                </span>
                {isNonOwnerMember && company ? (
                  <span className="rounded-full bg-[var(--gp-accent)]/15 px-2.5 py-0.5 text-xs font-semibold text-[var(--gp-accent-strong)]">
                    {company.legalName} · {formatTeamRoleSl(company.role)}
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    handleSignOut()
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--gp-line)] px-2.5 py-1 text-xs font-medium text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Odjava
                </button>
              </div>
            </div>

            {inviteBanner ? (
              <div
                role={inviteBanner.tone === "warn" ? "alert" : "status"}
                className={`mt-4 rounded-xl border px-4 py-3 text-sm font-medium ${
                  inviteBanner.tone === "success"
                    ? "border-[var(--gp-status-ok)]/40 bg-[var(--gp-status-ok)]/10 text-[var(--gp-ink)]"
                    : "border-[var(--gp-status-warn)]/40 bg-[var(--gp-status-warn)]/10 text-[var(--gp-status-warn)]"
                }`}
              >
                {inviteBanner.text}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
              {/* 1. Naročnina in obračun */}
              <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm lg:sticky lg:top-24 lg:self-start">
                <div className="flex items-center gap-2">
                  <Users
                    className="h-5 w-5 text-[var(--gp-accent)]"
                    aria-hidden="true"
                  />
                  <h2 className="text-lg font-bold">Naročnina in obračun</h2>
                </div>

                <div className="mt-4 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-4">
                  {pendingPlan ? (
                    <div className="mb-3 rounded-lg border border-[var(--gp-status-warn)]/40 bg-[var(--gp-status-warn)]/10 px-3 py-2 text-xs font-medium text-[var(--gp-status-warn)]">
                      Čaka na potrditev plačila: {pendingPlan.productName}
                      {pendingPlan.paymentState === "awaiting_bank_transfer"
                        ? " (SEPA predračun)"
                        : " (kartica)"}
                      . Po potrditvi se paket samodejno aktivira.
                    </div>
                  ) : null}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-semibold">
                      Aktivni paket: {activePlan.nameSl}
                    </span>
                    <span className="gp-num text-xs text-[var(--gp-ink-muted)]">
                      Porabljeno: {formatVpogledCountSI(activePlan.monthlyUsed)}{" "}
                      / {formatVpogledCountSI(activePlan.monthlyLimit)}
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--gp-surface-muted)]">
                    <div
                      className="h-full bg-[var(--gp-accent)] transition-all"
                      style={{
                        width: `${
                          activePlan.monthlyLimit > 0
                            ? Math.min(
                                100,
                                Math.round(
                                  (activePlan.monthlyUsed /
                                    activePlan.monthlyLimit) *
                                    100
                                )
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                  {activePlan.currentPeriodEnd ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--gp-ink-muted)]">
                      <span>
                        {activePlan.cancelAtPeriodEnd
                          ? `Naročnina se zaključi ${formatDateSI(activePlan.currentPeriodEnd)}.`
                          : `Naslednje podaljšanje: ${formatDateSI(activePlan.currentPeriodEnd)}.`}
                      </span>
                      {activePlan.cancelAtPeriodEnd ? (
                        <span className="rounded-full bg-[var(--gp-status-warn)]/15 px-2 py-0.5 text-[11px] font-semibold text-[var(--gp-status-warn)]">
                          Preklic zakazan ob koncu obdobja
                        </span>
                      ) : null}
                    </div>
                  ) : activePlan.cancelAtPeriodEnd ? (
                    <p className="mt-2 text-xs font-semibold text-[var(--gp-status-warn)]">
                      Preklic zakazan ob koncu obdobja
                    </p>
                  ) : null}
                  {activePlan.pendingSku ? (
                    <p className="mt-2 text-xs font-medium text-[var(--gp-accent)]">
                      Zakazano znižanje na{" "}
                      <strong>
                        {getPlanChangeSpec(activePlan.pendingSku)?.nameSl ??
                          activePlan.pendingSku}
                      </strong>
                      {activePlan.scheduledChangeAt
                        ? ` (stopi v veljavo ${formatDateSI(activePlan.scheduledChangeAt)})`
                        : " ob koncu trenutnega obračunskega obdobja"}
                      .
                    </p>
                  ) : null}
                  {creditPacks.length > 0 ? (
                    <div className="mt-3 rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3 py-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--gp-ink)]">
                          Projektna zaloga kreditov
                        </span>
                        <span className="gp-num font-bold text-[var(--gp-accent)]">
                          {creditPacks.reduce(
                            (sum, p) => sum + p.creditsRemaining,
                            0
                          )}{" "}
                          kreditov na voljo
                        </span>
                      </div>
                      <ul className="mt-1.5 space-y-1 text-[11px] text-[var(--gp-ink-muted)]">
                        {creditPacks.map((pack) => (
                          <li
                            key={pack.id}
                            className="flex flex-wrap items-center justify-between gap-2"
                          >
                            <span>
                              {pack.sku === "pack_5"
                                ? "Paket 5 kreditov"
                                : pack.sku === "pack_10"
                                  ? "Paket 10 kreditov"
                                  : pack.sku}
                              : {pack.creditsRemaining} / {pack.creditsTotal}
                            </span>
                            <span>
                              {pack.expiresAt
                                ? `Velja do ${formatDateSI(pack.expiresAt)}`
                                : "Veljavnost 12 mesecev"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {isNonOwnerMember && company ? (
                    <div className="mt-3 rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface)] px-3 py-2 text-xs text-[var(--gp-ink-muted)]">
                      Dostopate prek podjetja{" "}
                      <strong className="text-[var(--gp-ink)]">
                        {company.legalName}
                      </strong>{" "}
                      (podedovan paket:{" "}
                      <strong className="text-[var(--gp-ink)]">
                        {activePlan.nameSl}
                      </strong>
                      , vloga:{" "}
                      <strong className="text-[var(--gp-ink)]">
                        {formatTeamRoleSl(company.role)}
                      </strong>
                      ). Naročnino, plačilno kartico in obračunsko podjetje
                      upravlja izključno lastnik podjetja.
                    </div>
                  ) : null}
                  {canManageBilling && activePlan.tier !== "free" ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {activePlan.hasStripeCustomer ? (
                        <button
                          type="button"
                          disabled={subActionBusy}
                          onClick={() => {
                            void handleOpenBillingPortal()
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] disabled:opacity-50"
                        >
                          {activePlan.cancelAtPeriodEnd
                            ? "Obnovi ali upravljaj naročnino (Stripe)"
                            : "Upravljaj naročnino (Stripe)"}
                        </button>
                      ) : null}
                      {activePlan.hasStripeCustomer &&
                      getPlanChangeSpec(activePlan.code) ? (
                        <button
                          type="button"
                          disabled={subActionBusy}
                          onClick={() => {
                            setPlanSwitchOpen((prev) => !prev)
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--gp-accent)] bg-[var(--gp-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--gp-accent)] transition hover:bg-[var(--gp-accent)] hover:text-white disabled:opacity-50"
                        >
                          Zamenjaj paket
                        </button>
                      ) : null}
                      {!activePlan.cancelAtPeriodEnd &&
                      activePlan.subscriptionStatus === "active" ? (
                        <button
                          type="button"
                          disabled={subActionBusy}
                          onClick={() => {
                            setCancelConfirmOpen(true)
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--gp-status-warn)]/40 px-3 py-1.5 text-xs font-semibold text-[var(--gp-status-warn)] transition hover:bg-[var(--gp-status-warn)]/10 disabled:opacity-50"
                        >
                          Prekliči naročnino ob koncu obdobja
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  {canManageBilling && planSwitchOpen ? (
                    <div className="mt-3 space-y-2.5 rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] p-3 text-xs">
                      <p className="font-semibold text-[var(--gp-ink)]">
                        Zamenjava paketa ali obračunskega cikla
                      </p>
                      <div className="grid gap-1.5 sm:grid-cols-2">
                        {getAllPlanChangeSpecs().map((spec) => {
                          const isCurrent = spec.sku === activePlan.code
                          const canCancelScheduled =
                            isCurrent && Boolean(activePlan.pendingSku)
                          const { direction } = classifyPlanChangeDetails(
                            activePlan.code,
                            spec.sku
                          )
                          const isSelected = selectedSwitchSku === spec.sku

                          return (
                            <button
                              key={spec.sku}
                              type="button"
                              disabled={
                                (isCurrent && !canCancelScheduled) ||
                                subActionBusy
                              }
                              onClick={() => {
                                setSelectedSwitchSku(spec.sku)
                              }}
                              className={`flex flex-col items-start rounded-lg border p-2 text-left transition ${
                                isCurrent && !canCancelScheduled
                                  ? "cursor-default border-[var(--gp-line)] bg-[var(--gp-surface-muted)] opacity-60"
                                  : isSelected
                                    ? "border-[var(--gp-accent-strong)] bg-[var(--gp-bg)] ring-1 ring-[var(--gp-accent-strong)]"
                                    : "border-[var(--gp-line)] hover:border-[var(--gp-accent)]"
                              }`}
                            >
                              <span className="font-semibold text-[var(--gp-ink)]">
                                {spec.nameSl}
                                {isCurrent ? " (trenutni)" : ""}
                              </span>
                              <span className="gp-num text-[11px] text-[var(--gp-ink-muted)]">
                                {formatEur(spec.amountEur)} /{" "}
                                {spec.billingPeriod === "annual"
                                  ? "leto"
                                  : "mesec"}
                              </span>
                              {canCancelScheduled ? (
                                <span className="mt-0.5 text-[10px] font-semibold text-[var(--gp-accent)]">
                                  Prekliči zakazano spremembo
                                </span>
                              ) : !isCurrent ? (
                                <span
                                  className={`mt-0.5 text-[10px] font-semibold ${
                                    direction === "upgrade"
                                      ? "text-[var(--gp-status-ok)]"
                                      : "text-[var(--gp-ink-muted)]"
                                  }`}
                                >
                                  {direction === "upgrade"
                                    ? "Takojšnja nadgradnja"
                                    : "Ob koncu obdobja"}
                                </span>
                              ) : null}
                            </button>
                          )
                        })}
                      </div>
                      {selectedSwitchSku
                        ? (() => {
                            const selectedClassification =
                              classifyPlanChangeDetails(
                                activePlan.code,
                                selectedSwitchSku
                              )
                            const isCancelScheduled =
                              selectedClassification.direction === "same" &&
                              Boolean(activePlan.pendingSku)
                            const isCycleSwitch =
                              selectedClassification.changeReason ===
                              "tier_upgrade_cycle_switch"

                            return (
                              <div className="space-y-2 rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] p-2.5">
                                <p className="text-[11px] leading-snug text-[var(--gp-ink-muted)]">
                                  {isCancelScheduled
                                    ? "Zakazana sprememba paketa bo preklicana in ostajate na trenutnem paketu."
                                    : selectedClassification.direction ===
                                        "upgrade"
                                      ? "Takojšnja nadgradnja — zaračuna se samo sorazmerna razlika."
                                      : isCycleSwitch
                                        ? "Sprememba paketa / obračunskega obdobja stopi v veljavo ob koncu trenutnega obdobja (brez vračil / dobropisov)."
                                        : "Znižanje paketa stopi v veljavo ob koncu trenutnega obračunskega obdobja (brez vračil / dobropisov)."}
                                </p>
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    disabled={subActionBusy}
                                    onClick={() => {
                                      void handleSwitchSubscription(
                                        selectedSwitchSku
                                      )
                                    }}
                                    className="rounded-lg bg-[var(--gp-accent-strong)] px-3 py-1.5 font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] disabled:opacity-50"
                                  >
                                    {subActionBusy
                                      ? "Posodabljam..."
                                      : isCancelScheduled
                                        ? "Potrdi preklic zakazane spremembe"
                                        : selectedClassification.direction ===
                                            "upgrade"
                                          ? "Potrdi takojšnjo nadgradnjo"
                                          : isCycleSwitch
                                            ? "Potrdi spremembo ob koncu obdobja"
                                            : "Potrdi znižanje ob koncu obdobja"}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={subActionBusy}
                                    onClick={() => {
                                      setPlanSwitchOpen(false)
                                      setSelectedSwitchSku("")
                                    }}
                                    className="rounded-lg border border-[var(--gp-line)] px-3 py-1.5 font-medium text-[var(--gp-ink)] hover:border-[var(--gp-accent)]"
                                  >
                                    Prekliči
                                  </button>
                                </div>
                              </div>
                            )
                          })()
                        : null}
                    </div>
                  ) : null}
                  {cancelConfirmOpen ? (
                    <div
                      role="dialog"
                      aria-modal="true"
                      aria-labelledby="cancel-sub-title"
                      className="mt-3 rounded-xl border border-[var(--gp-status-warn)]/50 bg-[var(--gp-surface)] p-3 text-xs"
                    >
                      <p
                        id="cancel-sub-title"
                        className="font-semibold text-[var(--gp-ink)]"
                      >
                        Potrditev preklica naročnine
                      </p>
                      <p className="mt-1 text-[var(--gp-ink-muted)]">
                        {activePlan.currentPeriodEnd
                          ? `Vaša naročnina ostane aktivna do konca trenutnega obdobja (${formatDateSI(activePlan.currentPeriodEnd)}), nato pa se ne bo več samodejno podaljšala.`
                          : "Vaša naročnina ostane aktivna do konca trenutnega obračunskega obdobja, nato pa se ne bo več samodejno podaljšala."}
                      </p>
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={subActionBusy}
                          onClick={() => {
                            void handleCancelSubscription()
                          }}
                          className="rounded-lg bg-[var(--gp-status-warn)] px-3 py-1.5 font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
                        >
                          {subActionBusy
                            ? "Preklicujem..."
                            : "Potrdi preklic ob koncu obdobja"}
                        </button>
                        <button
                          type="button"
                          disabled={subActionBusy}
                          onClick={() => {
                            setCancelConfirmOpen(false)
                          }}
                          className="rounded-lg border border-[var(--gp-line)] px-3 py-1.5 font-medium text-[var(--gp-ink)] hover:border-[var(--gp-accent)] disabled:opacity-50"
                        >
                          Prekliči
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>

                {planError ? (
                  <div
                    role="alert"
                    className="mt-3 rounded-xl border border-[var(--gp-status-warn)] bg-[var(--gp-bg)] p-3 text-xs font-medium text-[var(--gp-status-warn)]"
                  >
                    {planError}
                  </div>
                ) : null}
                {planResult ? (
                  <p
                    role="status"
                    className="mt-3 rounded-xl border border-[var(--gp-status-ok)]/40 bg-[var(--gp-bg)] p-3 text-xs text-[var(--gp-ink)]"
                  >
                    {planResult}
                  </p>
                ) : null}

                {canManageBilling ? (
                  <div className="mt-4">
                    <button
                      type="button"
                      aria-expanded={planChangeOpen}
                      disabled={subActionBusy}
                      onClick={() => {
                        setPlanChangeOpen((prev) => !prev)
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] disabled:opacity-50"
                    >
                      {planChangeOpen
                        ? "Skrij izbiro paketa"
                        : "Spremeni paket"}
                    </button>
                  </div>
                ) : null}

                {canManageBilling && planChangeOpen ? (
                  <div className="mt-4 space-y-3 border-t border-[var(--gp-line)] pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="racun-plan-select"
                        className="text-xs font-semibold text-[var(--gp-ink)]"
                      >
                        Izberite paket za aktivacijo:
                      </label>
                      <div className="inline-flex rounded-full border border-[var(--gp-line)] bg-[var(--gp-surface-muted)] p-0.5 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setBillingCycle("monthly")
                          }}
                          className={`rounded-full px-3 py-1 font-semibold ${
                            billingCycle === "monthly"
                              ? "bg-[var(--gp-surface)] text-[var(--gp-ink)]"
                              : "text-[var(--gp-ink-muted)]"
                          }`}
                        >
                          Mesečno
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setBillingCycle("annual")
                          }}
                          className={`rounded-full px-3 py-1 font-semibold ${
                            billingCycle === "annual"
                              ? "bg-[var(--gp-surface)] text-[var(--gp-ink)]"
                              : "text-[var(--gp-ink-muted)]"
                          }`}
                        >
                          Letno (-20 %)
                        </button>
                      </div>
                    </div>

                    <select
                      id="racun-plan-select"
                      value={selectedPlanSku}
                      onChange={(e) => {
                        setSelectedPlanSku(e.target.value)
                      }}
                      className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm"
                    >
                      {planOptions.map((opt) => (
                        <option key={opt.sku} value={opt.sku}>
                          {opt.nameSl} —{" "}
                          {formatEur(
                            billingCycle === "annual" &&
                              opt.sku !== "b2b_pro_prepaid_6m"
                              ? opt.annualMonthlyEur * 12
                              : opt.monthlyEur
                          )}
                        </option>
                      ))}
                    </select>

                    <div className="grid gap-2 sm:grid-cols-2">
                      <CompanyAutocomplete
                        value={companyName}
                        onValueChange={(val) => {
                          setCompanyName(val)
                          setCompanyId(null)
                        }}
                        onSelect={(c: CompanyCandidate) => {
                          setCompanyId(c.id ?? null)
                          setCompanyName(c.name)
                          setTaxNumber(c.isVatPayer ? `SI${c.taxId}` : c.taxId)
                          setCompanyAddress(c.address ?? "")
                          setCompanyPostalCode(c.postalCode ?? "")
                          setCompanyCity(c.city ?? "")
                        }}
                        hideLabel
                        ariaLabel="Naziv podjetja"
                        placeholder="Naziv podjetja (za račun)"
                        inputClassName="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] py-2 pr-8 pl-9 text-xs outline-none focus:border-[var(--gp-accent)]"
                      />
                      <input
                        type="text"
                        value={taxNumber}
                        onChange={(e) => {
                          setTaxNumber(e.target.value)
                          setCompanyId(null)
                        }}
                        placeholder="Davčna številka (npr. SI12345678)"
                        aria-label="Davčna številka"
                        className="rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-xs outline-none focus:border-[var(--gp-accent)]"
                      />
                    </div>

                    <p className="text-xs text-[var(--gp-ink-muted)]">
                      Znesek za plačilo:{" "}
                      <strong className="gp-num text-[var(--gp-ink)]">
                        {formatEur(effectivePlanPrice)}
                      </strong>
                    </p>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={planBusy}
                        onClick={() => {
                          handleActivatePlan("card")
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--gp-accent-strong)] px-4 py-2 text-xs font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] disabled:opacity-50"
                      >
                        <CreditCard
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                        Aktivacija s kartico (Stripe)
                      </button>
                      <button
                        type="button"
                        disabled={planBusy}
                        onClick={() => {
                          handleActivatePlan("bank_transfer")
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-4 py-2 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)] disabled:opacity-50"
                      >
                        <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
                        Predračun (SEPA nakazilo na račun podjetja)
                      </button>
                    </div>
                  </div>
                ) : null}
              </section>

              {/* 2. Moji nakupi in prenosi */}
              <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
                <div className="flex items-center gap-2">
                  <Download
                    className="h-5 w-5 text-[var(--gp-accent)]"
                    aria-hidden="true"
                  />
                  <h2 className="text-lg font-bold">Moji nakupi in prenosi</h2>
                </div>
                <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
                  Odklenjena poročila PDF in geodetski izvozi DXF/GPKG, povezani
                  z vašim računom ali e-poštnim naslovom.
                </p>
                {orders.length === 0 ? (
                  <div className="mt-4 rounded-xl border border-dashed border-[var(--gp-line)] p-4 text-sm text-[var(--gp-ink-muted)]">
                    Trenutno nimate zabeleženih plačanih naročil. Izberite
                    parcelo na{" "}
                    <Link
                      href="/"
                      className="font-medium text-[var(--gp-accent)] underline"
                    >
                      zemljevidu
                    </Link>{" "}
                    ali preverite primer na{" "}
                    <Link
                      href="/analiza/1735/118"
                      className="font-medium text-[var(--gp-accent)] underline"
                    >
                      primeru analize parcele
                    </Link>
                    .
                  </div>
                ) : (
                  <ul className="gp-thin-scroll mt-4 max-h-[520px] list-none space-y-3 overflow-y-auto pr-2 pl-0">
                    {orders.map((order) => {
                      const isAbandoned = isAbandonedPendingCardOrder(order)
                      const isUnpaid =
                        order.paymentState === "pending" ||
                        order.paymentState === "awaiting_bank_transfer"
                      const isProforma =
                        order.paymentMethod === "bank_transfer" ||
                        order.paymentState === "awaiting_bank_transfer"
                      const isUnpaidSepa = isProforma && isUnpaid
                      const isEditing = editingOrderId === order.orderId
                      const billingLabel =
                        order.billingSnapshot?.billingMode === "company" &&
                        order.billingSnapshot.legalName
                          ? `${order.billingSnapshot.legalName} (${order.billingSnapshot.taxNumber ?? ""})`
                          : "Osebno (fizična oseba)"

                      return (
                        <li
                          key={order.orderId}
                          className="space-y-2 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3 text-sm"
                        >
                          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <p className="font-semibold whitespace-nowrap">
                                  {order.invoiceNumber
                                    ? `Račun ${order.invoiceNumber}`
                                    : isUnpaidSepa
                                      ? `Predračun ${formatShortOrderId(order.orderId)}`
                                      : `Naročilo ${formatShortOrderId(order.orderId)}`}
                                </p>
                                {order.amountEur !== null &&
                                order.amountEur !== undefined ? (
                                  <span className="gp-num shrink-0 font-mono text-xs font-semibold whitespace-nowrap text-[var(--gp-ink)]">
                                    {formatEur(order.amountEur)}
                                  </span>
                                ) : null}
                                {order.paymentState === "paid" ? (
                                  <span
                                    title="Podatki na izdanem računu so nespremenljivi zaradi davčne skladnosti."
                                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--gp-status-ok)]/15 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-[var(--gp-status-ok)]"
                                  >
                                    <FileCheck
                                      className="h-3 w-3 shrink-0"
                                      aria-hidden="true"
                                    />
                                    Račun izdan
                                  </span>
                                ) : null}
                                {isUnpaidSepa ? (
                                  <span className="shrink-0 rounded-full bg-[var(--gp-status-warn)]/15 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-[var(--gp-status-warn)]">
                                    Čaka na plačilo
                                  </span>
                                ) : null}
                                {isAbandoned ? (
                                  <span className="shrink-0 rounded-full bg-[var(--gp-surface-muted)] px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-[var(--gp-ink-muted)]">
                                    Nedokončano plačilo
                                  </span>
                                ) : null}
                                {order.isTestMode ? (
                                  <span className="shrink-0 rounded-full bg-[var(--gp-status-warn)]/15 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-[var(--gp-status-warn)]">
                                    TEST
                                  </span>
                                ) : null}
                              </div>
                              <p className="text-xs text-[var(--gp-ink-muted)]">
                                {order.productName ?? order.sku ?? "Paket"} ·{" "}
                                {order.paymentState === "paid"
                                  ? "Plačano"
                                  : isAbandoned
                                    ? "Nedokončano plačilo"
                                    : order.paymentState === "pending"
                                      ? "V obdelavi"
                                      : order.paymentState ===
                                          "awaiting_bank_transfer"
                                        ? "Čaka na plačilo"
                                        : order.paymentState === "refunded"
                                          ? "Povrnjeno"
                                          : order.paymentState === "failed"
                                            ? "Neuspešno"
                                            : order.paymentState}{" "}
                                {order.koId && order.parcelNumber
                                  ? `· Parcela ${order.parcelNumber} (k.o. ${String(order.koId)}) `
                                  : ""}
                                · {formatDateTimeSI(order.createdAt)} · Plačnik:{" "}
                                {billingLabel}
                              </p>
                              {isUnpaidSepa &&
                              (order.paymentReferenceRf || order.dueDate) ? (
                                <p className="mt-1 font-mono text-[11px] text-[var(--gp-ink-muted)]">
                                  {order.paymentReferenceRf ? (
                                    <>
                                      Sklic:{" "}
                                      <strong className="text-[var(--gp-ink)]">
                                        {formatGroupedRfReference(
                                          order.paymentReferenceRf
                                        )}
                                      </strong>
                                    </>
                                  ) : null}
                                  {order.paymentReferenceRf && order.dueDate
                                    ? " · "
                                    : ""}
                                  {order.dueDate ? (
                                    <>
                                      Rok plačila:{" "}
                                      <strong className="text-[var(--gp-ink)]">
                                        {formatDateSI(order.dueDate)}
                                      </strong>
                                    </>
                                  ) : null}
                                </p>
                              ) : null}
                            </div>
                            <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs">
                              {isUnpaidSepa ? (
                                <a
                                  href={`/api/account/orders/${encodeURIComponent(order.orderId)}/proforma`}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--gp-accent)]/50 px-2.5 py-1 font-semibold whitespace-nowrap text-[var(--gp-accent)] hover:bg-[var(--gp-accent)]/10"
                                >
                                  <Download
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                  Prenesi predračun (PDF)
                                </a>
                              ) : order.paymentState === "paid" ? (
                                <a
                                  href={`/api/account/orders/${encodeURIComponent(order.orderId)}/proforma`}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--gp-line)] px-2.5 py-1 font-medium whitespace-nowrap hover:border-[var(--gp-accent)]"
                                >
                                  <Download
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                  Račun (PDF)
                                </a>
                              ) : null}
                              {isUnpaid && !isAbandoned ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isEditing) {
                                      setEditingOrderId(null)
                                    } else {
                                      setEditingOrderId(order.orderId)
                                      setEditBillingMode(
                                        order.billingSnapshot?.billingMode ===
                                          "company"
                                          ? "company"
                                          : "personal"
                                      )
                                      setEditBillingName(
                                        order.billingSnapshot?.legalName ?? ""
                                      )
                                      setEditBillingTax(
                                        order.billingSnapshot?.taxNumber ?? ""
                                      )
                                      setEditBillingMsg(null)
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--gp-line)] px-2.5 py-1 font-medium whitespace-nowrap hover:border-[var(--gp-accent)]"
                                >
                                  <Pencil
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                  Popravi plačnika
                                </button>
                              ) : null}
                              {order.koId && order.parcelNumber ? (
                                <Link
                                  href={`/analiza/${String(order.koId)}/${encodeURIComponent(order.parcelNumber.replaceAll("/", "-"))}`}
                                  className="rounded-lg border border-[var(--gp-line)] px-2.5 py-1 font-medium whitespace-nowrap hover:border-[var(--gp-accent)]"
                                >
                                  Analiza
                                </Link>
                              ) : null}
                              {order.paymentState === "paid" &&
                              order.koId &&
                              order.parcelNumber ? (
                                <>
                                  {order.sku !== "dxf_only" ? (
                                    <a
                                      href={`/analiza/${String(order.koId)}/${encodeURIComponent(order.parcelNumber.replaceAll("/", "-"))}/dokument.pdf?orderId=${order.orderId}`}
                                      onClick={() => {
                                        trackUmamiEvent(
                                          "paid_report_download",
                                          { source: "racun", type: "pdf" }
                                        )
                                      }}
                                      className="rounded-lg border border-[var(--gp-line)] px-2.5 py-1 font-medium whitespace-nowrap hover:border-[var(--gp-accent)]"
                                    >
                                      PDF
                                    </a>
                                  ) : null}
                                  {order.sku !== "pdf_report" &&
                                  order.sku !== "pdf_report_investor" ? (
                                    <>
                                      <a
                                        href={`/analiza/${String(order.koId)}/${encodeURIComponent(order.parcelNumber.replaceAll("/", "-"))}/skica.dxf?orderId=${order.orderId}`}
                                        onClick={() => {
                                          trackUmamiEvent(
                                            "paid_report_download",
                                            { source: "racun", type: "dxf" }
                                          )
                                        }}
                                        className="rounded-lg border border-[var(--gp-line)] px-2.5 py-1 font-medium whitespace-nowrap hover:border-[var(--gp-accent)]"
                                      >
                                        DXF
                                      </a>
                                      <a
                                        href={`/analiza/${String(order.koId)}/${encodeURIComponent(order.parcelNumber.replaceAll("/", "-"))}/skica.gpkg?orderId=${order.orderId}`}
                                        onClick={() => {
                                          trackUmamiEvent(
                                            "paid_report_download",
                                            { source: "racun", type: "gpkg" }
                                          )
                                        }}
                                        className="rounded-lg border border-[var(--gp-line)] px-2.5 py-1 font-medium whitespace-nowrap hover:border-[var(--gp-accent)]"
                                      >
                                        GPKG
                                      </a>
                                    </>
                                  ) : null}
                                </>
                              ) : null}
                            </div>
                          </div>

                          {isEditing ? (
                            <div className="space-y-2 rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface)] p-3 text-xs">
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditBillingMode("personal")
                                  }}
                                  className={`rounded-md border px-2.5 py-1 font-semibold ${
                                    editBillingMode === "personal"
                                      ? "border-[var(--gp-accent)] bg-[var(--gp-bg)]"
                                      : "border-[var(--gp-line)] text-[var(--gp-ink-muted)]"
                                  }`}
                                >
                                  Osebno
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditBillingMode("company")
                                  }}
                                  className={`rounded-md border px-2.5 py-1 font-semibold ${
                                    editBillingMode === "company"
                                      ? "border-[var(--gp-accent)] bg-[var(--gp-bg)]"
                                      : "border-[var(--gp-line)] text-[var(--gp-ink-muted)]"
                                  }`}
                                >
                                  Na podjetje
                                </button>
                              </div>
                              {editBillingMode === "company" ? (
                                <div className="grid gap-2 sm:grid-cols-2">
                                  <input
                                    type="text"
                                    value={editBillingName}
                                    onChange={(e) => {
                                      setEditBillingName(e.target.value)
                                    }}
                                    placeholder="Naziv podjetja"
                                    className="rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-2.5 py-1.5"
                                  />
                                  <input
                                    type="text"
                                    value={editBillingTax}
                                    onChange={(e) => {
                                      setEditBillingTax(e.target.value)
                                    }}
                                    placeholder="Davčna številka (8 števk)"
                                    className="rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-2.5 py-1.5"
                                  />
                                </div>
                              ) : null}
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={editBillingBusy}
                                  onClick={() => {
                                    void (async () => {
                                      setEditBillingBusy(true)
                                      setEditBillingMsg(null)
                                      try {
                                        const res = await fetch(
                                          `/api/account/orders/${order.orderId}/billing`,
                                          {
                                            method: "PATCH",
                                            headers: {
                                              "content-type":
                                                "application/json",
                                            },
                                            body: JSON.stringify({
                                              billingMode: editBillingMode,
                                              legalName:
                                                editBillingMode === "company"
                                                  ? editBillingName
                                                  : undefined,
                                              taxNumber:
                                                editBillingMode === "company"
                                                  ? editBillingTax
                                                  : undefined,
                                            }),
                                          }
                                        )
                                        const data = (await res.json()) as {
                                          ok?: boolean
                                          error?: string
                                        }
                                        if (!res.ok) {
                                          setEditBillingMsg(
                                            data.error ??
                                              "Posodobitev ni uspela."
                                          )
                                        } else {
                                          setEditingOrderId(null)
                                          await loadWorkspace()
                                        }
                                      } finally {
                                        setEditBillingBusy(false)
                                      }
                                    })()
                                  }}
                                  className="rounded-full bg-[var(--gp-accent-strong)] px-3 py-1 font-semibold text-[var(--gp-accent-contrast)]"
                                >
                                  {editBillingBusy
                                    ? "Shranjujem..."
                                    : "Shrani plačnika"}
                                </button>
                                {editBillingMsg ? (
                                  <span className="text-[var(--gp-status-warn)]">
                                    {editBillingMsg}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            </div>

            {inviteBanner ? (
              <div
                role={inviteBanner.tone === "warn" ? "alert" : "status"}
                className={`mt-4 rounded-xl border px-4 py-3 text-sm font-medium ${
                  inviteBanner.tone === "success"
                    ? "border-[var(--gp-status-ok)]/40 bg-[var(--gp-status-ok)]/10 text-[var(--gp-ink)]"
                    : "border-[var(--gp-status-warn)]/40 bg-[var(--gp-status-warn)]/10 text-[var(--gp-status-warn)]"
                }`}
              >
                {inviteBanner.text}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
              <div className="flex flex-col gap-6">
                {/* 2b. Shranjena podjetja (3-nivojsko fakturiranje) */}
                <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
                  <div className="flex items-center gap-2">
                    <Building2
                      className="h-5 w-5 text-[var(--gp-accent)]"
                      aria-hidden="true"
                    />
                    <h2 className="text-lg font-bold">
                      Moja shranjena podjetja
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
                    Shranite podatke podjetij za hiter B2B nakup ali nastavite
                    plačnika za prihodnje naročniške račune.
                  </p>

                  {savedCompanies.length > 0 ? (
                    <ul className="mt-3 space-y-2">
                      {savedCompanies.map((comp) => (
                        <li
                          key={comp.companyId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-semibold text-[var(--gp-ink)]">
                              {comp.legalName}
                            </span>{" "}
                            <span className="font-mono text-[var(--gp-ink-muted)]">
                              (
                              {comp.isVatPayer
                                ? `SI${comp.taxNumber}`
                                : comp.taxNumber}
                              )
                            </span>
                            {comp.address ? (
                              <p className="text-[11px] text-[var(--gp-ink-muted)]">
                                {[comp.address, comp.postalCode, comp.city]
                                  .filter(Boolean)
                                  .join(", ")}
                              </p>
                            ) : null}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {billingCompanyId === comp.companyId ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--gp-status-ok)]/15 px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-[var(--gp-status-ok)]">
                                <Check className="h-3 w-3" aria-hidden="true" />
                                Aktivno za naročnino
                              </span>
                            ) : canManageBilling &&
                              activePlan.tier !== "free" ? (
                              <button
                                type="button"
                                onClick={() => {
                                  void (async () => {
                                    const res = await fetch(
                                      "/api/account/subscription/billing-company",
                                      {
                                        method: "PATCH",
                                        headers: {
                                          "content-type": "application/json",
                                        },
                                        body: JSON.stringify({
                                          billingCompanyId: comp.companyId,
                                        }),
                                      }
                                    )
                                    if (res.ok) {
                                      setBillingCompanyId(comp.companyId)
                                      setCompanyMsg(
                                        `Podjetje ${comp.legalName} nastavljeno za prihodnja naročniška podaljšanja.`
                                      )
                                      await loadWorkspace()
                                    } else {
                                      setCompanyMsg(
                                        "Nastavitev podjetja za naročnino ni uspela."
                                      )
                                    }
                                  })()
                                }}
                                className="rounded-lg border border-[var(--gp-line)] px-2.5 py-1 font-medium whitespace-nowrap hover:border-[var(--gp-accent)]"
                              >
                                Uporabi za naročnino
                              </button>
                            ) : null}
                            {(() => {
                              const isLastCompany = savedCompanies.length <= 1
                              const isActiveBillingCompany =
                                billingCompanyId === comp.companyId
                              const deleteDisabled =
                                !canManageBilling ||
                                isLastCompany ||
                                isActiveBillingCompany
                              const deleteTitle = !canManageBilling
                                ? "Brisanje podjetja lahko izvede samo lastnik računa."
                                : isActiveBillingCompany
                                  ? "Podjetja ni mogoče izbrisati, ker je nastavljeno kot aktivni plačnik naročnine."
                                  : isLastCompany
                                    ? "Zadnjega shranjenega podjetja ni mogoče izbrisati. Najprej dodajte drugo podjetje."
                                    : `Odstrani ${comp.legalName}`

                              return (
                                <button
                                  type="button"
                                  disabled={deleteDisabled}
                                  title={deleteTitle}
                                  aria-label={`Odstrani ${comp.legalName}`}
                                  onClick={() => {
                                    if (deleteDisabled) return
                                    void (async () => {
                                      setCompanyMsg(null)
                                      const res = await fetch(
                                        `/api/account/companies?companyId=${encodeURIComponent(comp.companyId)}`,
                                        { method: "DELETE" }
                                      )
                                      if (res.ok) {
                                        setCompanyMsg(
                                          `Podjetje ${comp.legalName} je odstranjeno.`
                                        )
                                        await loadWorkspace()
                                      } else {
                                        let data: { error?: string }
                                        try {
                                          data = (await res.json()) as {
                                            error?: string
                                          }
                                        } catch {
                                          data = {}
                                        }
                                        setCompanyMsg(
                                          data.error ??
                                            (res.status === 409
                                              ? "Podjetja ni mogoče izbrisati, ker je zadnje shranjeno ali aktivni plačnik naročnine."
                                              : "Brisanje podjetja ni uspelo.")
                                        )
                                      }
                                    })()
                                  }}
                                  className="rounded-lg border border-[var(--gp-line)] p-1 text-[var(--gp-ink-muted)] hover:text-[var(--gp-status-warn)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-[var(--gp-ink-muted)]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )
                            })()}
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  <div className="mt-4 space-y-2 rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3">
                    <CompanyAutocomplete
                      onSelect={(c: CompanyCandidate) => {
                        setNewCompName(c.name)
                        setNewCompTax(c.isVatPayer ? `SI${c.taxId}` : c.taxId)
                        setNewCompAddress(c.address ?? "")
                        setNewCompPostal(c.postalCode ?? "")
                        setNewCompCity(c.city ?? "")
                      }}
                      label="Dodaj podjetje (FURS / EU VIES)"
                    />
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={newCompName}
                        onChange={(e) => {
                          setNewCompName(e.target.value)
                        }}
                        placeholder="Naziv podjetja"
                        className="rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        value={newCompTax}
                        onChange={(e) => {
                          setNewCompTax(e.target.value)
                        }}
                        placeholder="Davčna številka (8 števk)"
                        className="rounded-lg border border-[var(--gp-line)] bg-[var(--gp-surface)] px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={
                          companyBusy ||
                          !newCompName.trim() ||
                          !newCompTax.trim()
                        }
                        onClick={() => {
                          void (async () => {
                            setCompanyBusy(true)
                            setCompanyMsg(null)
                            try {
                              const res = await fetch(
                                "/api/account/companies",
                                {
                                  method: "POST",
                                  headers: {
                                    "content-type": "application/json",
                                  },
                                  body: JSON.stringify({
                                    legalName: newCompName.trim(),
                                    taxNumber: newCompTax.trim(),
                                    address: newCompAddress.trim() || null,
                                    postalCode: newCompPostal.trim() || null,
                                    city: newCompCity.trim() || null,
                                  }),
                                }
                              )
                              const data = (await res.json()) as {
                                ok?: boolean
                                error?: string
                              }
                              if (!res.ok) {
                                setCompanyMsg(
                                  data.error ??
                                    "Shranjevanje podjetja ni uspelo."
                                )
                              } else {
                                setNewCompName("")
                                setNewCompTax("")
                                setNewCompAddress("")
                                setNewCompPostal("")
                                setNewCompCity("")
                                setCompanyMsg("Podjetje je shranjeno.")
                                await loadWorkspace()
                              }
                            } finally {
                              setCompanyBusy(false)
                            }
                          })()
                        }}
                        className="rounded-full bg-[var(--gp-accent-strong)] px-3.5 py-1.5 text-xs font-semibold text-[var(--gp-accent-contrast)] disabled:opacity-50"
                      >
                        {companyBusy ? "Shranjujem..." : "Shrani podjetje"}
                      </button>
                      {companyMsg ? (
                        <div
                          role="status"
                          className="rounded-lg border border-[var(--gp-status-ok)]/40 bg-[var(--gp-surface)] px-3 py-1.5 text-xs font-medium text-[var(--gp-ink)]"
                        >
                          {companyMsg}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </section>

                {/* 4. Ekipa (multi-seat B2B) */}
                {company ? (
                  <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
                    <div className="flex items-center gap-2">
                      <Users
                        className="h-5 w-5 text-[var(--gp-accent)]"
                        aria-hidden="true"
                      />
                      <h2 className="text-lg font-bold">
                        Člani ekipe ({String(company.seatsUsed)} /{" "}
                        {String(company.seatsLimit)} sedežev)
                      </h2>
                    </div>
                    <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
                      Podjetje: {company.legalName}
                      {canManageTeam
                        ? " · upravljate povabila, vloge in člane"
                        : " · član nima pravic upravljanja"}
                    </p>

                    <ul className="mt-3 list-none space-y-2 pl-0 text-sm">
                      {company.members.map((m) => {
                        const memberNormRole = normalizeTeamRole(m.role)
                        const canEditMember =
                          canManageTeam &&
                          memberNormRole !== "owner" &&
                          m.status !== "revoked" &&
                          !(
                            callerTeamRole === "admin" &&
                            memberNormRole === "admin"
                          )

                        return (
                          <li
                            key={m.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2"
                          >
                            <span className="min-w-0">
                              <span className="block truncate font-medium">
                                {m.email}
                              </span>
                              <span className="text-xs text-[var(--gp-ink-muted)]">
                                {formatTeamRoleSl(m.role)}
                                {m.status === "invited" ? " · povabljen" : ""}
                                {m.status === "revoked" ? " · odstranjen" : ""}
                              </span>
                            </span>
                            {canEditMember ? (
                              <div className="flex items-center gap-2">
                                <select
                                  aria-label={`Vloga za ${m.email}`}
                                  disabled={teamBusy}
                                  value={memberNormRole}
                                  onChange={(e) => {
                                    void handleSetMemberRole(
                                      m.id,
                                      e.target.value as
                                        | "admin"
                                        | "moderator"
                                        | "member"
                                    )
                                  }}
                                  className="rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-2 py-1 text-xs outline-none focus:border-[var(--gp-accent)] disabled:opacity-50"
                                >
                                  <option value="member">Član</option>
                                  <option value="moderator">Moderator</option>
                                  {callerTeamRole === "owner" ? (
                                    <option value="admin">Administrator</option>
                                  ) : null}
                                </select>
                                <button
                                  type="button"
                                  disabled={teamBusy}
                                  onClick={() => {
                                    void handleRevokeMember(m.id)
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--gp-line)] px-2.5 py-1 text-xs font-medium text-[var(--gp-ink-muted)] hover:text-[var(--gp-status-error)] disabled:opacity-50"
                                >
                                  <Trash2
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  Odstrani
                                </button>
                              </div>
                            ) : null}
                          </li>
                        )
                      })}
                    </ul>

                    {canManageTeam ? (
                      <form
                        noValidate
                        onSubmit={(e) => {
                          handleInvite(e)
                        }}
                        className="mt-4 flex flex-col gap-2 sm:flex-row"
                      >
                        <input
                          type="email"
                          required
                          value={inviteEmail}
                          onChange={(e) => {
                            setInviteEmail(e.target.value)
                          }}
                          placeholder="sodelavec@podjetje.si"
                          className="min-w-0 flex-1 rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm outline-none focus:border-[var(--gp-accent)]"
                        />
                        <select
                          value={inviteRole}
                          onChange={(e) => {
                            setInviteRole(e.target.value as AssignableTeamRole)
                          }}
                          className="rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm outline-none focus:border-[var(--gp-accent)]"
                        >
                          <option value="member">Član</option>
                          <option value="moderator">Moderator</option>
                          <option value="admin">Administrator</option>
                        </select>
                        <button
                          type="submit"
                          disabled={teamBusy}
                          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--gp-accent-strong)] px-3.5 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] disabled:opacity-50"
                        >
                          {teamBusy ? "Pošiljam..." : "Povabi"}
                        </button>
                      </form>
                    ) : null}
                    {teamMessage ? (
                      <p className="mt-2 text-xs font-medium text-[var(--gp-status-warn)]">
                        {teamMessage}
                      </p>
                    ) : null}
                  </section>
                ) : null}

                {/* 5. Varnost računa */}
                <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
                  <div className="flex items-center gap-2">
                    <ShieldAlert
                      className="h-5 w-5 text-[var(--gp-accent)]"
                      aria-hidden="true"
                    />
                    <h2 className="text-lg font-bold">Varnost računa</h2>
                  </div>
                  <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
                    Prijavljeni e-poštni naslov: {userEmail}
                  </p>

                  <form
                    noValidate
                    onSubmit={(e) => {
                      handleSavePassword(e)
                    }}
                    className="mt-4 space-y-3"
                  >
                    {hasPassword ? (
                      <div>
                        <label
                          htmlFor="varnost-current-password"
                          className="mb-1 block text-xs font-semibold text-[var(--gp-ink)]"
                        >
                          Trenutno geslo
                        </label>
                        <div className="relative">
                          <input
                            id="varnost-current-password"
                            type={showCurrentPassword ? "text" : "password"}
                            autoComplete="current-password"
                            value={currentPassword}
                            onChange={(e) => {
                              setCurrentPassword(e.target.value)
                            }}
                            placeholder="••••••••"
                            className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] py-2.5 pr-10 pl-3 text-sm outline-none focus:border-[var(--gp-accent)]"
                          />
                          <button
                            type="button"
                            aria-pressed={showCurrentPassword}
                            aria-label={
                              showCurrentPassword
                                ? "Skrij trenutno geslo"
                                : "Prikaži trenutno geslo"
                            }
                            onClick={() => {
                              setShowCurrentPassword((prev) => !prev)
                            }}
                            className="absolute inset-y-0 right-0 flex items-center px-3 text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                          >
                            {showCurrentPassword ? (
                              <EyeOff className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>
                    ) : null}
                    <div>
                      <label
                        htmlFor="varnost-new-password"
                        className="mb-1 block text-xs font-semibold text-[var(--gp-ink)]"
                      >
                        Novo geslo (vsaj 8 znakov)
                      </label>
                      <div className="relative">
                        <input
                          id="varnost-new-password"
                          type={showNewPassword ? "text" : "password"}
                          autoComplete="new-password"
                          required
                          minLength={8}
                          value={newPassword}
                          onChange={(e) => {
                            setNewPassword(e.target.value)
                          }}
                          placeholder="••••••••"
                          className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] py-2.5 pr-10 pl-3 text-sm outline-none focus:border-[var(--gp-accent)]"
                        />
                        <button
                          type="button"
                          aria-pressed={showNewPassword}
                          aria-label={
                            showNewPassword ? "Skrij geslo" : "Prikaži geslo"
                          }
                          onClick={() => {
                            setShowNewPassword((prev) => !prev)
                          }}
                          className="absolute inset-y-0 right-0 flex items-center px-3 text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                        >
                          {showNewPassword ? (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="submit"
                        disabled={passwordBusy}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--gp-accent-strong)] px-3.5 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] disabled:opacity-50"
                      >
                        {passwordBusy ? "Shranjujem..." : "Shrani novo geslo"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void handleAddPasskey()
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--gp-line)] px-3.5 py-2 text-sm font-medium text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                      >
                        <KeyRound className="h-4 w-4" aria-hidden="true" />
                        Dodaj ključ Passkey
                      </button>
                    </div>
                  </form>
                  {passwordMessage ? (
                    <p className="mt-2 text-xs font-medium text-[var(--gp-status-warn)]">
                      {passwordMessage}
                    </p>
                  ) : null}
                </section>
              </div>

              <div className="flex flex-col gap-6">
                {/* 6. Shranjene parcele in projekti */}
                <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Layers
                        className="h-5 w-5 text-[var(--gp-accent)]"
                        aria-hidden="true"
                      />
                      <h2 className="text-lg font-bold">
                        Shranjene parcele in projekti
                      </h2>
                    </div>
                    <Link
                      href="/moje/parcele"
                      className="text-xs font-semibold text-[var(--gp-accent)] underline"
                    >
                      Odprite delovni prostor
                    </Link>
                  </div>
                  <div className="mt-4 space-y-3">
                    {mergedGroups.length > 0 ? (
                      <div className="space-y-2">
                        <p className="text-xs font-semibold tracking-wide text-[var(--gp-ink-muted)] uppercase">
                          Združene gradbene parcele
                        </p>
                        {mergedGroups.map((g) => (
                          <div
                            key={`${g.ko}-${g.parcels.join(",")}`}
                            className="flex items-center justify-between rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-sm"
                          >
                            <span>
                              k.o. {g.ko} · {g.parcels.join(", ")} (
                              {formatAreaM2(g.areaM2)})
                            </span>
                            <Link
                              href={`/analiza/${encodeURIComponent(g.ko)}/${encodeURIComponent(g.parcels[0] ?? "")}?parcels=${encodeURIComponent(g.parcels.join(","))}`}
                              className="text-xs font-semibold text-[var(--gp-accent)] underline"
                            >
                              Analiza
                            </Link>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {savedParcels.length === 0 && mergedGroups.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-[var(--gp-line)] p-4 text-sm text-[var(--gp-ink-muted)]">
                        Shranjene parcele iz brskalnika se prikažejo tukaj.
                        Dodajte parcele na zemljevidu ali v{" "}
                        <Link
                          href="/moje/parcele"
                          className="font-medium text-[var(--gp-accent)] underline"
                        >
                          Moje parcele
                        </Link>
                        .
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {savedParcels.slice(0, 5).map((p) => (
                          <div
                            key={p.eid}
                            className="flex items-center justify-between rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-sm"
                          >
                            <span>
                              k.o. {p.koId} {p.koName} · {p.parcelNumber} (
                              {formatAreaM2(p.areaOfficialM2)})
                            </span>
                            <div className="flex gap-3 text-xs font-semibold">
                              <Link
                                href={`/povzetek/${String(p.koId)}/${encodeURIComponent(p.parcelNumber.replaceAll("/", "-"))}`}
                                className="text-[var(--gp-ink-muted)] hover:text-[var(--gp-ink)]"
                              >
                                Povzetek
                              </Link>
                              <Link
                                href={`/analiza/${String(p.koId)}/${encodeURIComponent(p.parcelNumber.replaceAll("/", "-"))}`}
                                className="text-[var(--gp-accent)] underline"
                              >
                                Analiza
                              </Link>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>

                {/* 4. API ključi */}
                <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Key
                        className="h-5 w-5 text-[var(--gp-accent)]"
                        aria-hidden="true"
                      />
                      <h2 className="text-lg font-bold">
                        API ključi (X-API-Key)
                      </h2>
                    </div>
                    <Link
                      href="/api-docs"
                      className="text-xs font-semibold text-[var(--gp-accent)] underline"
                    >
                      API dokumentacija
                    </Link>
                  </div>
                  <p className="mt-1 text-xs text-[var(--gp-ink-muted)]">
                    {canCreateApiKeys(activePlan.tier)
                      ? `API dostop je odklenjen za vaš aktivni paket (${activePlan.nameSl}). Uporabite glavo X-API-Key za produkcijske zahtevke.`
                      : "Na brezplačnem paketu je API dostop omejen. Za produkcijske zahtevke nadgradite na paket Pro, Pro+ ali Studio."}
                  </p>

                  <form
                    onSubmit={(e) => {
                      handleCreateApiKey(e)
                    }}
                    className="mt-4 flex gap-2"
                  >
                    <input
                      type="text"
                      value={newKeyLabel}
                      onChange={(e) => {
                        setNewKeyLabel(e.target.value)
                      }}
                      placeholder="npr. QGIS vtičnik ali produkcija"
                      aria-label="Oznaka API ključa"
                      className="min-w-0 flex-1 rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm outline-none focus:border-[var(--gp-accent)]"
                    />
                    <button
                      type="submit"
                      disabled={
                        !newKeyLabel.trim() ||
                        !canCreateApiKeys(activePlan.tier)
                      }
                      className="shrink-0 rounded-xl bg-[var(--gp-accent-strong)] px-4 py-2 text-sm font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] disabled:opacity-50"
                    >
                      Ustvarite ključ
                    </button>
                  </form>
                  {apiKeyError ? (
                    <p
                      role="alert"
                      className="mt-2 text-xs font-medium text-[var(--gp-status-warn)]"
                    >
                      {apiKeyError}
                    </p>
                  ) : null}

                  {createdRawKey ? (
                    <div className="mt-3 rounded-xl border border-[var(--gp-status-ok)]/40 bg-[var(--gp-bg)] p-3 text-xs">
                      <p className="font-semibold text-[var(--gp-status-ok)]">
                        Nov API ključ (kopirajte takoj, kasneje ne bo več
                        viden):
                      </p>
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        <code className="font-mono break-all text-[var(--gp-ink)]">
                          {createdRawKey}
                        </code>
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard.writeText(createdRawKey)
                            setCopiedKey(true)
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--gp-line)] px-2 py-1 font-semibold"
                        >
                          {copiedKey ? (
                            <Check className="h-3.5 w-3.5 text-[var(--gp-status-ok)]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copiedKey ? "Kopirano" : "Kopirajte"}
                        </button>
                      </div>
                    </div>
                  ) : null}

                  <div className="mt-4 space-y-2">
                    {apiKeys.length === 0 ? (
                      <p className="text-xs text-[var(--gp-ink-muted)]">
                        Še nimate ustvarjenih API ključev.
                      </p>
                    ) : (
                      apiKeys.map((k) => (
                        <div
                          key={k.id}
                          className="flex items-center justify-between rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] px-3 py-2 text-xs"
                        >
                          <div>
                            <p className="font-semibold">
                              {k.label}{" "}
                              {k.revoked ? (
                                <span className="text-[var(--gp-status-warn)]">
                                  (Preklican)
                                </span>
                              ) : null}
                            </p>
                            <p className="font-mono text-[var(--gp-ink-muted)]">
                              {k.prefix}... · {String(k.requestCount)} zahtev
                            </p>
                          </div>
                          {!k.revoked ? (
                            <button
                              type="button"
                              onClick={() => {
                                handleRevokeApiKey(k.id)
                              }}
                              className="rounded-lg border border-[var(--gp-line)] px-2.5 py-1 font-medium text-[var(--gp-status-warn)] hover:border-[var(--gp-status-warn)]"
                            >
                              Prekličite
                            </button>
                          ) : null}
                        </div>
                      ))
                    )}
                  </div>
                </section>

                {/* 5. Blagovna podoba poročil (Pro+ / Studio) */}
                <section className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-6 shadow-sm">
                  <div className="flex items-center gap-2">
                    <ImageIcon
                      className="h-5 w-5 text-[var(--gp-accent)]"
                      aria-hidden="true"
                    />
                    <h2 className="text-lg font-bold">
                      Blagovna podoba poročil (Pro+ in Studio)
                    </h2>
                  </div>
                  {activePlan.tier === "pro_plus" ||
                  activePlan.tier === "studio" ? (
                    <form
                      noValidate
                      onSubmit={handleSaveBrand}
                      className="mt-4 space-y-3 text-xs"
                    >
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor="brand-name"
                            className="block font-semibold text-[var(--gp-ink)]"
                          >
                            Naziv podjetja na naslovnici
                          </label>
                          <input
                            id="brand-name"
                            type="text"
                            required
                            maxLength={120}
                            value={brandDisplayName}
                            onChange={(e) =>
                              setBrandDisplayName(e.target.value)
                            }
                            placeholder="Arhitekturni biro d.o.o."
                            className="mt-1 w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm outline-none focus:border-[var(--gp-accent)]"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="brand-mode"
                            className="block font-semibold text-[var(--gp-ink)]"
                          >
                            Način prikaza v PDF
                          </label>
                          <select
                            id="brand-mode"
                            value={
                              activePlan.tier === "pro_plus"
                                ? "co_brand"
                                : brandMode
                            }
                            disabled={activePlan.tier === "pro_plus"}
                            onChange={(e) =>
                              setBrandMode(
                                e.target.value as "co_brand" | "white_label"
                              )
                            }
                            className="mt-1 w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm outline-none focus:border-[var(--gp-accent)]"
                          >
                            <option value="co_brand">
                              So-blagovna podoba (Pro+)
                            </option>
                            {activePlan.tier === "studio" ? (
                              <option value="white_label">
                                Bela oznaka — popoln lasten ovitek (Studio)
                              </option>
                            ) : null}
                          </select>
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label
                            htmlFor="brand-subtitle"
                            className="block font-semibold text-[var(--gp-ink)]"
                          >
                            Podnaslov (neobvezno)
                          </label>
                          <input
                            id="brand-subtitle"
                            type="text"
                            maxLength={160}
                            value={brandSubtitle}
                            onChange={(e) => setBrandSubtitle(e.target.value)}
                            placeholder="Prostorsko in geodetsko svetovanje"
                            className="mt-1 w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm outline-none focus:border-[var(--gp-accent)]"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="brand-accent"
                            className="block font-semibold text-[var(--gp-ink)]"
                          >
                            Poudarna barva (HEX)
                          </label>
                          <div className="mt-1 flex items-center gap-2">
                            <input
                              id="brand-accent"
                              type="color"
                              value={
                                /^#[0-9A-Fa-f]{6}$/.test(brandAccentHex)
                                  ? brandAccentHex
                                  : "#B4532A"
                              }
                              onChange={(e) =>
                                setBrandAccentHex(e.target.value)
                              }
                              className="h-10 w-12 shrink-0 cursor-pointer rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] p-1"
                            />
                            <input
                              type="text"
                              aria-label="Koda poudarne barve (HEX)"
                              maxLength={7}
                              pattern="^#[0-9A-Fa-f]{6}$"
                              value={brandAccentHex}
                              onChange={(e) =>
                                setBrandAccentHex(e.target.value)
                              }
                              placeholder="#B4532A"
                              className="h-10 w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 font-mono text-sm uppercase outline-none focus:border-[var(--gp-accent)]"
                            />
                          </div>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="brand-footer"
                          className="block font-semibold text-[var(--gp-ink)]"
                        >
                          Kontaktni podatek v nogi poročila
                        </label>
                        <input
                          id="brand-footer"
                          type="text"
                          maxLength={200}
                          value={brandFooterContact}
                          onChange={(e) =>
                            setBrandFooterContact(e.target.value)
                          }
                          placeholder="info@biro.si · www.biro.si"
                          className="mt-1 w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-2 text-sm outline-none focus:border-[var(--gp-accent)]"
                        />
                      </div>

                      <div>
                        <span className="block font-semibold text-[var(--gp-ink)]">
                          Logotip (PNG, JPEG ali WebP, do 512 KB)
                        </span>
                        <div className="mt-1.5 flex flex-wrap items-center gap-3">
                          <input
                            id="brand-logo"
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={(e) =>
                              setBrandLogoFile(e.target.files?.[0] ?? null)
                            }
                            className="sr-only"
                          />
                          <label
                            htmlFor="brand-logo"
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--gp-line-control)] bg-[var(--gp-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--gp-ink)] transition hover:border-[var(--gp-accent)]"
                          >
                            <Upload
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Izberi logotip
                          </label>
                          <span className="text-xs text-[var(--gp-ink-muted)]">
                            {brandLogoFile
                              ? brandLogoFile.name
                              : "Datoteka ni izbrana"}
                          </span>
                        </div>
                      </div>

                      {brandLogoPreviewLocal || brandState?.logoPreviewUrl ? (
                        <div className="flex items-center justify-between rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3">
                          <div className="flex items-center gap-3">
                            <div className="flex h-12 max-w-[180px] items-center justify-center rounded border border-[var(--gp-line)] bg-white p-2">
                              <Image
                                src={
                                  brandLogoPreviewLocal ??
                                  brandState?.logoPreviewUrl ??
                                  ""
                                }
                                alt={
                                  brandDisplayName ||
                                  brandState?.displayName ||
                                  "Logotip"
                                }
                                width={160}
                                height={40}
                                unoptimized
                                className="h-8 w-auto max-w-[160px] object-contain"
                              />
                            </div>
                            <span className="text-xs text-[var(--gp-ink-muted)]">
                              {brandLogoPreviewLocal
                                ? "Predogled (še ni shranjeno)"
                                : `Naložen logotip (${brandState?.mode === "white_label" ? "bela etiketa" : "soznamčenje"})`}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={brandBusy}
                            onClick={() => {
                              void handleDeleteBrand()
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--gp-line)] px-2.5 py-1 text-xs font-medium text-[var(--gp-status-warn)] hover:border-[var(--gp-status-warn)]"
                          >
                            <Trash2
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Odstrani
                          </button>
                        </div>
                      ) : null}

                      {brandMessage ? (
                        <p className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-2.5 text-xs text-[var(--gp-ink)]">
                          {brandMessage}
                        </p>
                      ) : null}

                      <button
                        type="submit"
                        disabled={brandBusy}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--gp-accent-strong)] px-4 py-2 text-xs font-semibold text-[var(--gp-accent-contrast)] transition hover:bg-[var(--gp-accent)] disabled:opacity-50"
                      >
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        {brandBusy
                          ? "Shranjevanje..."
                          : "Shranite blagovno podobo"}
                      </button>
                    </form>
                  ) : (
                    <p className="mt-3 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
                      Nalaganje lastnega logotipa na PDF poročila je na voljo
                      pri paketih <strong>Pro+</strong> (so-blagovna podoba) in{" "}
                      <strong>Studio</strong> (popolna bela oznaka).
                    </p>
                  )}
                </section>
              </div>
            </div>

            {/* 6. Izbris računa in osebnih podatkov (GDPR) */}
            <section className="w-full rounded-2xl border border-[var(--gp-status-warn)]/30 bg-[var(--gp-surface)] p-6 shadow-sm">
              <div className="flex items-center gap-2">
                <ShieldAlert
                  className="h-5 w-5 text-[var(--gp-status-warn)]"
                  aria-hidden="true"
                />
                <h2 className="text-lg font-bold">
                  Izbris računa in osebnih podatkov (GDPR)
                </h2>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[var(--gp-ink-muted)]">
                Trajno izbriše vaš uporabniški račun, seje, ključe Passkey,
                shranjene parcele, logotip ter prekliče vse API ključe in
                aktivne naročnine. Finančni zapisi računov ostanejo
                psevdonimizirani za zakonsko hrambo.
              </p>

              {!gdprModalOpen ? (
                <button
                  type="button"
                  onClick={() => setGdprModalOpen(true)}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-[var(--gp-status-warn)]/50 px-4 py-2 text-xs font-semibold text-[var(--gp-status-warn)] transition hover:bg-[var(--gp-status-warn)]/10"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Zahtevaj izbris računa
                </button>
              ) : (
                <div className="mt-4 space-y-3 rounded-xl border border-[var(--gp-status-warn)]/40 bg-[var(--gp-bg)] p-4 text-xs">
                  <p className="font-semibold text-[var(--gp-ink)]">
                    Za potrditev vpišite natančno:{" "}
                    <span className="font-mono">IZBRIŠI MOJ RAČUN</span>
                  </p>
                  <input
                    type="text"
                    value={gdprConfirmText}
                    onChange={(e) => setGdprConfirmText(e.target.value)}
                    placeholder="IZBRIŠI MOJ RAČUN"
                    className="w-full rounded-xl border border-[var(--gp-line-control)] bg-[var(--gp-surface)] px-3 py-2 font-mono text-xs outline-none focus:border-[var(--gp-status-warn)]"
                  />
                  {gdprError ? (
                    <p className="font-medium text-[var(--gp-status-warn)]">
                      {gdprError}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={gdprBusy}
                      onClick={() => {
                        void handleDeleteAccount()
                      }}
                      className="rounded-full bg-red-600 px-4 py-2 font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
                    >
                      {gdprBusy ? "Brisanje..." : "Potrdi trajni izbris"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setGdprModalOpen(false)
                        setGdprConfirmText("")
                        setGdprError(null)
                      }}
                      className="rounded-full border border-[var(--gp-line)] px-4 py-2 font-semibold text-[var(--gp-ink-muted)]"
                    >
                      Prekliči
                    </button>
                  </div>
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <div className="pb-12">
        <MarcomFooter />
      </div>
    </div>
  )
}
