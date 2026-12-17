import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import {
  ArrowLeft,
  ArrowRight,
  BanIcon,
  Copy,
  EllipsisIcon,
  TriangleAlertIcon,
} from "lucide-react";
import {
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { Alert, AlertTitle } from "@/components/ui/alert";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DottedDivider } from "@/components/ui/dotted-divider";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MonetaryDisplay } from "@/components/ui/monetary-display";
import { ReceiptEdge } from "@/components/ui/receipt-edge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import CriticalActionConfirmationDialog from "@/components/Common/CriticalActionConfirmationDialog";

import { ButtonHrefLink } from "@/components/Common/ButtonHrefLink";
import { ButtonLink } from "@/components/Common/ButtonLink";
import { PatientAge } from "@/components/Patient/PatientAge";
import {
  useShortcutFallback,
  useShortcutSubContext,
} from "@/context/ShortcutContext";
import {
  INVOICE_STATUS_COLORS,
  InvoiceStatus,
} from "@/types/billing/invoice/invoice";
import {
  getPaymentTypeLabelKey,
  PAYMENT_RECONCILIATION_METHOD_MAP,
  PAYMENT_RECONCILIATION_OUTCOME_COLORS,
  PAYMENT_RECONCILIATION_STATUS_COLORS,
  PaymentReconciliationRead,
  PaymentReconciliationStatus,
  PaymentReconciliationType,
} from "@/types/billing/paymentReconciliation/paymentReconciliation";
import paymentReconciliationApi from "@/types/billing/paymentReconciliation/paymentReconciliationApi";
import { UserReadMinimal } from "@/types/user/user";
import { ShortcutBadge } from "@/Utils/keyboardShortcutComponents";
import mutate from "@/Utils/request/mutate";
import query from "@/Utils/request/query";
import { formatDateTime, formatName } from "@/Utils/utils";

const DATE_TIME = "D MMM YYYY, h:mm A";
const DATE = "D MMM YYYY";
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// Friendly display of an enum value: "preriodic_payment" → "Preriodic Payment".
function humanize(str: string): string {
  if (!str) return "";
  return str.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

/** The start and end of an ID, which tell IDs apart at a glance. */
function middleTruncate(id: string) {
  return id.length > 16 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
}

const isVoid = (status: PaymentReconciliationStatus) =>
  status === PaymentReconciliationStatus.cancelled ||
  status === PaymentReconciliationStatus.entered_in_error;

function PaymentReconciliationShow({
  facilityId,
  paymentReconciliationId,
}: {
  facilityId: string;
  paymentReconciliationId: string;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [errorDialogOpen, setErrorDialogOpen] = useState(false);

  useShortcutSubContext("facility:payment");

  const { data: payment, isLoading } = useQuery({
    queryKey: ["paymentReconciliation", paymentReconciliationId],
    queryFn: query(paymentReconciliationApi.retrievePaymentReconciliation, {
      pathParams: { facilityId, paymentReconciliationId },
    }),
    enabled: !!paymentReconciliationId,
  });

  const { mutate: cancelPayment, isPending } = useMutation({
    mutationFn: mutate(paymentReconciliationApi.cancelPaymentReconciliation, {
      pathParams: { facilityId, paymentReconciliationId },
    }),
    onSuccess: () => {
      toast.success(t("payment_status_updated"));
      queryClient.invalidateQueries({
        queryKey: ["paymentReconciliation", paymentReconciliationId],
      });
      setCancelDialogOpen(false);
      setErrorDialogOpen(false);
    },
  });

  const handleCancelPayment = () => {
    cancelPayment({
      reason: PaymentReconciliationStatus.cancelled,
    });
  };

  const handleMarkAsError = () => {
    cancelPayment({
      reason: PaymentReconciliationStatus.entered_in_error,
    });
  };

  // The ⋯ menu holds both; with it closed, C and E still open their dialog.
  const canVoid = !!payment && !isVoid(payment.status) && !isPending;
  useShortcutFallback(
    "mark-payment-cancelled",
    canVoid ? () => setCancelDialogOpen(true) : undefined,
  );
  useShortcutFallback(
    "mark-payment-error",
    canVoid ? () => setErrorDialogOpen(true) : undefined,
  );

  // Both dialogs belong to the ⋯ menu, opened from it or with C / E: focus
  // returns to its trigger when they close. Once the payment is void that
  // trigger is gone, and focus goes to Print receipt, the next action in the
  // row, instead of the page body.
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const printRef = useRef<HTMLAnchorElement>(null);
  const dialogFinalFocus = () =>
    menuTriggerRef.current?.isConnected
      ? menuTriggerRef.current
      : printRef.current;
  const status = payment?.status;
  const previousStatus = useRef(status);
  useEffect(() => {
    const voided =
      !!status &&
      !!previousStatus.current &&
      !isVoid(previousStatus.current) &&
      isVoid(status);
    previousStatus.current = status;
    if (voided && document.activeElement === document.body) {
      printRef.current?.focus();
    }
  }, [status]);

  if (!isLoading && !payment) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="text-center">
          <h2 className="text-2xl font-bold">{t("payment_not_found")}</h2>
          <p className="mt-2 text-muted-foreground">
            {t("payment_may_not_exist")}
          </p>
          <ButtonHrefLink
            className="mt-4"
            href={`/facility/${facilityId}/billing/payments`}
            back
          >
            {t("back_to_payments")}
          </ButtonHrefLink>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <ButtonHrefLink
        variant="link"
        className="self-start px-0"
        href={`/facility/${facilityId}/billing/payments`}
        back
        data-shortcut-id="go-back"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t("back_to_payments")}
      </ButtonHrefLink>

      {payment ? (
        <>
          <PaymentHeader
            payment={payment}
            facilityId={facilityId}
            printRef={printRef}
            menu={
              !isVoid(payment.status) && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      ref={menuTriggerRef}
                      variant="outline"
                      size="icon"
                      aria-label={t("more_actions")}
                    >
                      <EllipsisIcon className="size-4" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      variant="destructive"
                      disabled={isPending}
                      onSelect={() => setCancelDialogOpen(true)}
                    >
                      {t("mark_as_cancelled")}
                      <ShortcutBadge
                        actionId="mark-payment-cancelled"
                        className="ms-auto"
                      />
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      variant="destructive"
                      disabled={isPending}
                      onSelect={() => setErrorDialogOpen(true)}
                    >
                      {t("mark_as_entered_in_error")}
                      <ShortcutBadge
                        actionId="mark-payment-error"
                        className="ms-auto"
                      />
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )
            }
          />
          <PaymentBody payment={payment} facilityId={facilityId} />
        </>
      ) : (
        <PaymentSkeleton />
      )}

      <CriticalActionConfirmationDialog
        title={t("confirm_cancel_payment")}
        description={
          <>
            <p>{t("cancel_payment_confirmation_message")}</p>
            <p className="mt-3 font-semibold">
              {t("this_action_cannot_be_undone")}
            </p>
          </>
        }
        confirmationText={t("cancel_payment_confirmation_text")}
        actionButtonText={t("proceed")}
        onConfirm={handleCancelPayment}
        isLoading={isPending}
        open={cancelDialogOpen}
        onOpenChange={setCancelDialogOpen}
        finalFocus={dialogFinalFocus}
        variant="destructive"
        icon={<BanIcon className="size-4 text-red-500" />}
      />
      <CriticalActionConfirmationDialog
        title={t("confirm_mark_as_error")}
        description={
          <>
            <p>{t("mark_as_error_confirmation_message")}</p>
            <p className="mt-3 font-semibold">
              {t("this_action_cannot_be_undone")}
            </p>
          </>
        }
        confirmationText={t("mark_as_error_confirmation_text")}
        actionButtonText={t("proceed")}
        onConfirm={handleMarkAsError}
        isLoading={isPending}
        open={errorDialogOpen}
        onOpenChange={setErrorDialogOpen}
        finalFocus={dialogFinalFocus}
        variant="destructive"
        icon={<TriangleAlertIcon className="size-4 text-red-500" />}
      />
    </div>
  );
}

// The page's frames. The loaded page and its skeleton fill the same frames,
// so the skeleton has the page's boxes, grid and rows.

/** Amount first on a phone; actions in one full-width row under it. */
function HeaderFrame({
  eyebrow,
  amount,
  date,
  actions,
}: {
  eyebrow: ReactNode;
  amount: ReactNode;
  date: ReactNode;
  actions: ReactNode;
}) {
  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-4 pt-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex min-h-6 flex-wrap items-center gap-2">
            {eyebrow}
          </div>
          <div className="order-first lg:order-none">{amount}</div>
          {date}
        </div>
        <div className="flex w-full gap-2 lg:w-auto">{actions}</div>
      </CardContent>
    </Card>
  );
}

/** Two columns at lg: the record, and an aside beside it. */
function BodyFrame({ main, aside }: { main: ReactNode; aside: ReactNode }) {
  return (
    <Card size="sm">
      <div className="flex flex-col lg:flex-row">
        <div className="flex min-w-0 flex-1 flex-col gap-6 p-4">{main}</div>
        <aside className="shrink-0 rounded-b-lg border-t border-border bg-muted-background lg:w-80 lg:rounded-none lg:rounded-e-lg lg:border-t-0 lg:border-s">
          <div className="flex flex-col gap-6 p-4 lg:sticky lg:top-4">
            {aside}
          </div>
        </aside>
      </div>
    </Card>
  );
}

function SectionFrame({
  id,
  heading,
  children,
}: {
  id?: string;
  heading: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="text-sm font-semibold">
        {heading}
      </h2>
      <div className="mt-2">{children}</div>
    </section>
  );
}

/** The receipt pattern: a white slip on a muted tray, its foot torn off. */
function ReceiptFrame({
  top,
  issued,
  rows,
}: {
  top: ReactNode;
  issued: ReactNode;
  rows: ReactNode;
}) {
  return (
    <div className="max-w-md rounded-md border border-border bg-muted-background px-2 pt-2">
      <div className="flex flex-col gap-3 bg-white p-4">
        <div className="flex min-h-6 items-center justify-between gap-2">
          {top}
        </div>
        {issued}
        <DottedDivider />
        <dl className="flex flex-col gap-2 text-sm">{rows}</dl>
      </div>
      <ReceiptEdge direction="down" shadow />
    </div>
  );
}

function ReceiptRow({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}

interface DetailItem {
  key: string;
  label: ReactNode;
  value: ReactNode;
  /** Spans both columns. */
  wide?: boolean;
}

/** Label over value, two to a row; every row the same height. */
function DetailList({ items }: { items: DetailItem[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
      {items.map((item) => (
        <div
          key={item.key}
          className={cn("min-w-0", item.wide && "col-span-2")}
        >
          <dt className="text-xs text-muted-foreground">{item.label}</dt>
          <dd className="mt-0.5 flex min-h-6 items-center text-sm font-medium tabular-nums wrap-anywhere">
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function PaidByFrame({
  avatar,
  name,
  meta,
  link,
}: {
  avatar: ReactNode;
  name: ReactNode;
  meta: ReactNode;
  link: ReactNode;
}) {
  return (
    <>
      <div className="flex items-center gap-3">
        {avatar}
        <div className="flex min-w-0 flex-col">
          {name}
          {meta}
        </div>
      </div>
      <div className="mt-1 flex">{link}</div>
    </>
  );
}

function TimelineFrame({
  events,
}: {
  events: { key: string; label: ReactNode; meta: ReactNode }[];
}) {
  return (
    <ol className="flex flex-col gap-3 text-sm">
      {events.map((event) => (
        <li key={event.key} className="flex flex-col">
          {event.label}
          {event.meta}
        </li>
      ))}
    </ol>
  );
}

// The loaded page.

/** "Payment", "Refund", "Advance", "Incoming Transfer" … */
function typeLabels(payment: PaymentReconciliationRead, t: TFunction) {
  switch (payment.reconciliation_type) {
    case PaymentReconciliationType.payment:
      return [t(payment.is_credit_note ? "refund" : "payment")];
    case PaymentReconciliationType.advance:
      return payment.is_credit_note
        ? [t("refund"), t("advance")]
        : [t("advance")];
    default:
      return [
        t(
          getPaymentTypeLabelKey(
            payment.reconciliation_type,
            payment.is_credit_note,
          ),
        ),
      ];
  }
}

function PaymentHeader({
  payment,
  facilityId,
  printRef,
  menu,
}: {
  payment: PaymentReconciliationRead;
  facilityId: string;
  printRef: Ref<HTMLAnchorElement>;
  menu: ReactNode;
}) {
  const { t } = useTranslation();
  const eyebrow = [
    ...typeLabels(payment, t),
    t(PAYMENT_RECONCILIATION_METHOD_MAP[payment.method]),
  ].join(" · ");

  return (
    <HeaderFrame
      eyebrow={
        <>
          <h1 className="text-sm font-medium text-muted-foreground">
            {eyebrow}
          </h1>
          <Badge variant={PAYMENT_RECONCILIATION_STATUS_COLORS[payment.status]}>
            {t(payment.status)}
          </Badge>
        </>
      }
      amount={
        <MonetaryDisplay
          amount={payment.amount}
          className="block text-3xl font-bold tabular-nums"
        />
      }
      date={
        payment.payment_datetime && (
          <p className="text-sm text-muted-foreground tabular-nums">
            <time dateTime={payment.payment_datetime}>
              {formatDateTime(payment.payment_datetime, DATE_TIME)}
            </time>
          </p>
        )
      }
      actions={
        <>
          {payment.target_invoice && (
            <ButtonLink
              variant="outline"
              className="flex-1 lg:flex-none"
              to="/facility/$facilityId/billing/invoices/$invoiceId"
              params={{ facilityId, invoiceId: payment.target_invoice.id }}
            >
              {t("view_invoice")}
              <ShortcutBadge actionId="view-invoice" />
            </ButtonLink>
          )}
          <ButtonLink
            ref={printRef}
            variant="primary"
            className="flex-1 lg:flex-none"
            to="/facility/$facilityId/billing/payments/$paymentReconciliationId/print"
            params={{ facilityId, paymentReconciliationId: payment.id }}
          >
            {t("print_receipt")}
            <ShortcutBadge actionId="print-payment-receipt" variant="primary" />
          </ButtonLink>
          {menu}
        </>
      }
    />
  );
}

function PaymentBody({
  payment,
  facilityId,
}: {
  payment: PaymentReconciliationRead;
  facilityId: string;
}) {
  const { t } = useTranslation();
  const id = useId();
  const invoice = payment.target_invoice;
  const patient = payment.account?.patient;
  const isTransfer =
    payment.reconciliation_type === PaymentReconciliationType.adjustment;

  // A transfer names its other account only in the note it was saved with.
  const noteAccountId = isTransfer ? payment.note?.match(UUID)?.[0] : undefined;
  const otherAccountId =
    noteAccountId && noteAccountId !== payment.account?.id
      ? noteAccountId
      : undefined;
  // That note says nothing the from → to links don't.
  const noteIsTransferLink =
    !!otherAccountId &&
    payment.note ===
      t(
        payment.is_credit_note
          ? "outgoing_transfer_note"
          : "incoming_transfer_note",
        { account: otherAccountId },
      );

  const strip = isVoid(payment.status) ? (
    <Alert variant="destructive">
      <AlertTitle>
        {t(
          payment.status === PaymentReconciliationStatus.cancelled
            ? "payment_cancelled"
            : "payment_entered_in_error",
        )}
      </AlertTitle>
    </Alert>
  ) : invoice?.status === InvoiceStatus.issued ? (
    <Alert variant="warning">
      <AlertTitle>{t("invoice_not_settled")}</AlertTitle>
    </Alert>
  ) : null;

  const halfItems: DetailItem[] = [
    {
      key: "reference",
      label: t("reference_number"),
      value: payment.reference_number || "—",
    },
    {
      key: "location",
      label: t("received_at"),
      value: payment.location?.name || "—",
    },
    { key: "kind", label: t("kind"), value: humanize(payment.kind) },
    {
      key: "issuer",
      label: t("issuer_type"),
      value: humanize(payment.issuer_type),
    },
    {
      key: "outcome",
      label: t("outcome"),
      value: (
        <Badge variant={PAYMENT_RECONCILIATION_OUTCOME_COLORS[payment.outcome]}>
          {t(payment.outcome)}
        </Badge>
      ),
    },
  ];
  if (payment.authorization) {
    halfItems.push({
      key: "authorization",
      label: t("authorization"),
      value: payment.authorization,
    });
  }
  if (payment.disposition) {
    halfItems.push({
      key: "disposition",
      label: t("disposition"),
      value: payment.disposition,
    });
  }
  const isCash = payment.method === "cash";
  if (isCash && payment.tendered_amount != null) {
    halfItems.push({
      key: "tendered",
      label: t("amount_tendered"),
      value: <MonetaryDisplay amount={payment.tendered_amount} />,
    });
  }
  if (isCash && !payment.is_credit_note && payment.returned_amount != null) {
    halfItems.push({
      key: "returned",
      label: t("change_returned"),
      value: <MonetaryDisplay amount={payment.returned_amount} />,
    });
  }
  // Two to a row: an odd one out takes the whole row.
  if (halfItems.length % 2 === 1) halfItems[halfItems.length - 1].wide = true;

  const items: DetailItem[] = [...halfItems];
  if (payment.note && !noteIsTransferLink) {
    items.push({
      key: "note",
      label: t("note"),
      value: <span className="whitespace-pre-line">{payment.note}</span>,
      wide: true,
    });
  }
  items.push({
    key: "id",
    label: t("payment_id"),
    value: <PaymentId id={payment.id} />,
    wide: true,
  });

  return (
    <BodyFrame
      main={
        <>
          {strip}
          {invoice && !isTransfer && (
            <SectionFrame
              id={`${id}-invoice`}
              heading={t("applied_to_invoice")}
            >
              <ReceiptFrame
                top={
                  <>
                    <ButtonLink
                      variant="link"
                      className="hit-area-y-3 h-auto min-w-0 px-0 tabular-nums"
                      to="/facility/$facilityId/billing/invoices/$invoiceId"
                      params={{ facilityId, invoiceId: invoice.id }}
                    >
                      <span className="truncate">{invoice.number}</span>
                    </ButtonLink>
                    <Badge variant={INVOICE_STATUS_COLORS[invoice.status]}>
                      {t(invoice.status)}
                    </Badge>
                  </>
                }
                issued={
                  invoice.issue_date && (
                    <p className="text-sm text-muted-foreground tabular-nums">
                      {t("issued_on", {
                        date: formatDateTime(invoice.issue_date, DATE),
                      })}
                    </p>
                  )
                }
                rows={
                  <>
                    <ReceiptRow
                      label={t("invoice_total")}
                      value={<MonetaryDisplay amount={invoice.total_gross} />}
                    />
                    <ReceiptRow
                      label={t(
                        payment.is_credit_note ? "this_refund" : "this_payment",
                      )}
                      value={<MonetaryDisplay amount={payment.amount} />}
                    />
                  </>
                }
              />
            </SectionFrame>
          )}
          {isTransfer && payment.account && (
            <SectionFrame id={`${id}-transfer`} heading={t("accounts")}>
              <TransferAccounts
                payment={payment}
                facilityId={facilityId}
                otherAccountId={otherAccountId}
              />
            </SectionFrame>
          )}
          <SectionFrame id={`${id}-details`} heading={t("payment_details")}>
            <DetailList items={items} />
          </SectionFrame>
        </>
      }
      aside={
        <>
          {patient && (
            <SectionFrame id={`${id}-paid-by`} heading={t("paid_by")}>
              <PaidByFrame
                avatar={
                  <Avatar size="lg">
                    <AvatarFallback>{initials(patient.name)}</AvatarFallback>
                  </Avatar>
                }
                name={
                  <p className="truncate text-sm font-medium">{patient.name}</p>
                }
                meta={
                  <p className="text-sm text-muted-foreground tabular-nums">
                    <PatientAge patient={patient} />
                    {patient.gender && <> · {t(`GENDER__${patient.gender}`)}</>}
                  </p>
                }
                link={
                  <ButtonLink
                    variant="link"
                    className="px-0"
                    to="/facility/$facilityId/billing/account/$accountId"
                    params={{ facilityId, accountId: payment.account.id }}
                  >
                    {t("view_account")}
                    <ShortcutBadge actionId="view-account" />
                  </ButtonLink>
                }
              />
            </SectionFrame>
          )}
          <SectionFrame id={`${id}-timeline`} heading={t("payment_timeline")}>
            <PaymentTimeline payment={payment} />
          </SectionFrame>
        </>
      }
    />
  );
}

function TransferAccounts({
  payment,
  facilityId,
  otherAccountId,
}: {
  payment: PaymentReconciliationRead;
  facilityId: string;
  otherAccountId?: string;
}) {
  const { t } = useTranslation();
  const thisAccount = (
    <ButtonLink
      variant="link"
      className="hit-area-y-3 h-auto min-w-0 px-0"
      to="/facility/$facilityId/billing/account/$accountId"
      params={{ facilityId, accountId: payment.account.id }}
    >
      <span className="truncate">{payment.account.name}</span>
    </ButtonLink>
  );
  const otherAccount = otherAccountId && (
    <ButtonLink
      variant="link"
      className="hit-area-y-3 h-auto min-w-0 px-0 font-mono tabular-nums"
      to="/facility/$facilityId/billing/account/$accountId"
      params={{ facilityId, accountId: otherAccountId }}
    >
      <span aria-hidden="true">{middleTruncate(otherAccountId)}</span>
      <span className="sr-only">{otherAccountId}</span>
    </ButtonLink>
  );
  // An outgoing transfer (a credit note) leaves this account.
  const [from, to] = payment.is_credit_note
    ? [thisAccount, otherAccount]
    : [otherAccount, thisAccount];

  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      {from}
      {from && to && (
        <>
          <ArrowRight
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <span className="sr-only">{t("to")}</span>
        </>
      )}
      {to}
    </p>
  );
}

function PaymentId({ id }: { id: string }) {
  const { t } = useTranslation();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(id);
      toast.success(t("copied_to_clipboard"));
    } catch {
      toast.error(t("copy_payment_id_failed"));
    }
  };
  return (
    <span className="flex min-w-0 items-center gap-1">
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="truncate font-mono font-normal" aria-hidden="true">
            {middleTruncate(id)}
          </span>
        </TooltipTrigger>
        <TooltipContent className="font-mono">{id}</TooltipContent>
      </Tooltip>
      <span className="sr-only">{id}</span>
      {/* 32px, inside the row's 24px line; 44px to hit. */}
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className="hit-area-1.5 -my-1"
        aria-label={t("copy_payment_id")}
        onClick={copy}
      >
        <Copy className="size-3.5" aria-hidden="true" />
      </Button>
    </span>
  );
}

interface TimelineEvent {
  key: string;
  label: string;
  by: UserReadMinimal;
  at: string;
}

function PaymentTimeline({ payment }: { payment: PaymentReconciliationRead }) {
  const { t } = useTranslation();
  // Times show to the minute: a save within the minute it was recorded
  // changed nothing the reader can see.
  const changedAfterCreation =
    formatDateTime(payment.modified_date, DATE_TIME) !==
    formatDateTime(payment.created_date, DATE_TIME);

  // Newest first.
  const events: TimelineEvent[] = [];
  if (isVoid(payment.status)) {
    events.push({
      key: "status",
      label: t(payment.status),
      by: payment.updated_by,
      at: payment.modified_date,
    });
  } else if (changedAfterCreation) {
    events.push({
      key: "modified",
      label: t("last_modified"),
      by: payment.updated_by,
      at: payment.modified_date,
    });
  }
  events.push({
    key: "recorded",
    label: t("payment_recorded"),
    by: payment.created_by,
    at: payment.created_date,
  });

  return (
    <TimelineFrame
      events={events.map((event) => ({
        key: event.key,
        label: <p className="font-medium">{event.label}</p>,
        meta: (
          <p className="text-muted-foreground tabular-nums">
            {formatName(event.by)} ·{" "}
            <time dateTime={event.at}>
              {formatDateTime(event.at, DATE_TIME)}
            </time>
          </p>
        ),
      }))}
    />
  );
}

// The loading state: the frames of an active payment on a settled invoice,
// the most common page, each line a Skeleton of the line's height.

/** A line of text: as tall as the text's line, `className` sets the width. */
function TextLine({ className }: { className: string }) {
  return (
    <span className="flex h-5 items-center">
      <Skeleton className={cn("h-3.5", className)} />
    </span>
  );
}

function PaymentSkeleton() {
  const detail = (key: string, wide = false): DetailItem => ({
    key,
    label: <Skeleton className="h-4 w-20" />,
    value: <Skeleton className="h-4 w-28" />,
    wide,
  });
  return (
    <div className="contents" aria-hidden="true">
      <HeaderFrame
        eyebrow={<Skeleton className="h-6 w-52" />}
        amount={<Skeleton className="h-9 w-40" />}
        date={<TextLine className="w-36" />}
        actions={
          <>
            <Skeleton className="h-12 flex-1 md:h-10 lg:w-35.5 lg:flex-none" />
            <Skeleton className="h-12 flex-1 md:h-10 lg:w-36 lg:flex-none" />
            <Skeleton className="size-12 md:size-10" />
          </>
        }
      />
      <BodyFrame
        main={
          <>
            <SectionFrame heading={<TextLine className="w-32" />}>
              <ReceiptFrame
                top={
                  <>
                    <Skeleton className="h-5 w-32" />
                    <Skeleton className="h-6 w-20" />
                  </>
                }
                issued={<TextLine className="w-32" />}
                rows={
                  <>
                    <ReceiptRow
                      label={<TextLine className="w-24" />}
                      value={<TextLine className="w-20" />}
                    />
                    <ReceiptRow
                      label={<TextLine className="w-24" />}
                      value={<TextLine className="w-20" />}
                    />
                  </>
                }
              />
            </SectionFrame>
            <SectionFrame heading={<TextLine className="w-32" />}>
              <DetailList
                items={[
                  detail("reference"),
                  detail("location"),
                  detail("kind"),
                  detail("issuer"),
                  detail("outcome", true),
                  detail("id", true),
                ]}
              />
            </SectionFrame>
          </>
        }
        aside={
          <>
            <SectionFrame heading={<TextLine className="w-16" />}>
              <PaidByFrame
                avatar={<Skeleton className="size-10 rounded-full" />}
                name={<TextLine className="w-36" />}
                meta={<TextLine className="w-24" />}
                link={
                  <span className="flex h-12 items-center md:h-10">
                    <Skeleton className="h-4 w-24" />
                  </span>
                }
              />
            </SectionFrame>
            <SectionFrame heading={<TextLine className="w-32" />}>
              <TimelineFrame
                events={[
                  {
                    key: "recorded",
                    label: <TextLine className="w-32" />,
                    meta: <TextLine className="w-48" />,
                  },
                ]}
              />
            </SectionFrame>
          </>
        }
      />
    </div>
  );
}

export default PaymentReconciliationShow;
