import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import {
  ArrowLeft,
  ArrowRight,
  BanIcon,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  EllipsisIcon,
  Eye,
  Printer,
  TriangleAlertIcon,
} from "lucide-react";
import {
  type ReactElement,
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Card, CardContent } from "@/components/ui/card";
import { DottedDivider } from "@/components/ui/dotted-divider";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@/components/ui/item";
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
import { navigate } from "@/lib/router/navigate";
import { usePaymentListNavigation } from "@/pages/Facility/billing/paymentReconciliation/usePaymentListNavigation";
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
  // Previous / next and the browser's history open another payment on this
  // page, which stays mounted: a confirmation left open was for the last one.
  const [dialogsFor, setDialogsFor] = useState(paymentReconciliationId);
  if (dialogsFor !== paymentReconciliationId) {
    setDialogsFor(paymentReconciliationId);
    setCancelDialogOpen(false);
    setErrorDialogOpen(false);
  }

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
  // The same payment's status: previous / next opens another payment, whose
  // status is not a change.
  const previousStatus = useRef({ id: payment?.id, status });
  useEffect(() => {
    const before = previousStatus.current;
    const voided =
      !!status &&
      before.id === payment?.id &&
      !!before.status &&
      !isVoid(before.status) &&
      isVoid(status);
    previousStatus.current = { id: payment?.id, status };
    if (!voided) return;
    // Void now, by this page or another (a refetch): neither action applies.
    setCancelDialogOpen(false);
    setErrorDialogOpen(false);
    if (document.activeElement === document.body) {
      printRef.current?.focus();
    }
  }, [payment?.id, status]);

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
    <div className="flex flex-col gap-2 max-w-5xl w-full mx-auto py-4">
      {/* Small, but as easy to hit as a default button (48px, 40px from md;
          the hit area grows from inside the 1px border). */}
      <div className="flex items-center justify-between gap-2">
        <ButtonHrefLink
          variant="ghost"
          className="hit-area-y-1.75 md:hit-area-y-0.75"
          size="sm"
          href={`/facility/${facilityId}/billing/payments`}
          back
          data-shortcut-id="go-back"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t("back_to_payments")}
        </ButtonHrefLink>
        <PaymentStepper
          facilityId={facilityId}
          paymentId={paymentReconciliationId}
        />
      </div>

      {/* The payment's cards, or their loading state. */}
      <div className="flex flex-col gap-4">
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
                        data-shortcut-target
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
                        data-shortcut-target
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
      </div>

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
      <CardContent className="flex flex-col gap-4 pt-4 lg:flex-row lg:items-center lg:justify-between">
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

/**
 * The receipt pattern: a card-coloured slip on a muted tray, its foot torn
 * off. The invoice on top (number, status, issue date, its actions), then the
 * amounts: the invoice's total, and under a rule this payment, the slip's
 * total.
 */
function ReceiptFrame({
  title,
  issued,
  actions,
  total,
  payment,
}: {
  title: ReactNode;
  issued: ReactNode;
  actions: ReactNode;
  total: ReactNode;
  payment: ReactNode;
}) {
  return (
    <div className="w-full rounded-md border border-border bg-muted-background px-1 pt-1 pb-1">
      <div className="flex flex-col gap-4 bg-card p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            {/* The number stays whole: the badge wraps under it first. */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {title}
            </div>
            {issued}
          </div>
          <div className="shrink-0">{actions}</div>
        </div>
        <DottedDivider />
        <dl className="flex flex-col gap-3 text-sm">
          {total}
          <div className="border-t border-border pt-3">{payment}</div>
        </dl>
      </div>
      {/* ReceiptEdge sets fill="white"; a CSS fill outranks that attribute. */}
      <ReceiptEdge direction="down" shadow className="[&_path]:fill-card" />
    </div>
  );
}

function ReceiptRow({
  label,
  value,
  emphasis = false,
}: {
  label: ReactNode;
  value: ReactNode;
  /** The slip's total: its label in the text colour, its amount larger. */
  emphasis?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt
        className={cn(
          emphasis ? "font-medium text-foreground" : "text-muted-foreground",
        )}
      >
        {label}
      </dt>
      <dd
        className={cn(
          "tabular-nums",
          emphasis ? "text-lg font-semibold" : "font-medium",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

interface DetailItem {
  key: string;
  label: ReactNode;
  value: ReactNode;
  /** Spans the whole row. */
  wide?: boolean;
  /** Spans the whole row on a phone only: an odd one out of two. */
  wideOnPhone?: boolean;
}

/** Label over value: four to a row from md, two on a phone. */
function DetailList({ items }: { items: DetailItem[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-4">
      {items.map((item) => (
        <div
          key={item.key}
          className={cn(
            "min-w-0",
            item.wide && "col-span-2 md:col-span-4",
            item.wideOnPhone && "col-span-2 md:col-span-1",
          )}
        >
          <dt className="text-xs text-muted-foreground">{item.label}</dt>
          <dd className="mt-0.5 flex items-center text-sm font-medium tabular-nums wrap-anywhere">
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Who paid: the whole card links to their account. */
function PaidByFrame({
  name,
  meta,
  action,
  link,
}: {
  name: ReactNode;
  meta: ReactNode;
  action: ReactNode;
  /** The account's link, rendered as the card; a plain card without it. */
  link?: ReactElement;
}) {
  return (
    <Item
      variant="outline"
      size="sm"
      className="bg-background shadow-xs"
      render={link}
    >
      <ItemContent className="min-w-0 gap-0">
        {/* w-fit by default: capped, so a long name truncates. */}
        <ItemTitle className="max-w-full leading-5">{name}</ItemTitle>
        {meta && (
          <ItemDescription className="leading-5">{meta}</ItemDescription>
        )}
      </ItemContent>
      <ItemActions>{action}</ItemActions>
    </Item>
  );
}

function TimelineFrame({
  events,
}: {
  events: { key: string; dot: string; label: ReactNode; meta: ReactNode }[];
}) {
  return (
    <ol className="flex flex-col text-sm">
      {events.map((event, index) => {
        const last = index === events.length - 1;
        return (
          <li key={event.key} className="flex gap-3">
            {/* The dot sits on the label's line; the rail runs to the next. */}
            <div className="flex flex-col items-center" aria-hidden="true">
              <span
                className={cn("mt-1.5 size-2 shrink-0 rounded-full", event.dot)}
              />
              {!last && <span className="mt-1.5 w-px flex-1 bg-border" />}
            </div>
            <div className={cn("flex min-w-0 flex-col", !last && "pb-4")}>
              {event.label}
              {event.meta}
            </div>
          </li>
        );
      })}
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
  const invoice = payment.target_invoice;
  // View invoice sits in the arrow's menu; with it closed, V still opens it.
  useShortcutFallback(
    "view-invoice",
    invoice
      ? () =>
          navigate({
            to: "/facility/$facilityId/billing/invoices/$invoiceId",
            params: { facilityId, invoiceId: invoice.id },
          })
      : undefined,
  );
  // What the payment is and how it was paid; its outcome follows as a badge.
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
          {/* Just the dot and the label, in the outcome's colour: no pill. */}
          <Badge
            variant={PAYMENT_RECONCILIATION_OUTCOME_COLORS[payment.outcome]}
            dot
            className="border-transparent bg-transparent px-0 dark:border-transparent dark:bg-transparent"
          >
            {t(payment.outcome)}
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
        // One line from sm; on a phone the ID takes its own line.
        <div className="flex flex-col gap-1 text-sm text-muted-foreground tabular-nums sm:flex-row sm:items-center sm:gap-2">
          <span className="flex items-center gap-2">
            <Badge
              variant={PAYMENT_RECONCILIATION_STATUS_COLORS[payment.status]}
              dot
            >
              {t(payment.status)}
            </Badge>
            {payment.payment_datetime && (
              <time dateTime={payment.payment_datetime}>
                {formatDateTime(payment.payment_datetime, DATE_TIME)}
              </time>
            )}
          </span>
          <span className="hidden sm:inline" aria-hidden="true">
            ·
          </span>
          <p className="flex items-center gap-1.5">
            {t("payment_id")}:
            <PaymentId id={payment.id} />
          </p>
        </div>
      }
      actions={
        <>
          {/* Print receipt; its arrow holds the invoice's own actions. */}
          <ButtonGroup className="flex-1 lg:flex-none">
            <ButtonLink
              ref={printRef}
              variant="secondary"
              className="flex-1 lg:flex-none"
              to="/facility/$facilityId/billing/payments/$paymentReconciliationId/print"
              params={{ facilityId, paymentReconciliationId: payment.id }}
            >
              {t("print_receipt")}
              <ShortcutBadge actionId="print-payment-receipt" />
            </ButtonLink>
            {invoice && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="secondary"
                    size="icon"
                    aria-label={t("invoice_options")}
                  >
                    <ChevronDown className="size-4" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem asChild>
                    <Link
                      to="/facility/$facilityId/billing/invoices/$invoiceId"
                      params={{ facilityId, invoiceId: invoice.id }}
                    >
                      {t("view_invoice")}
                      <ShortcutBadge
                        actionId="view-invoice"
                        className="ms-auto"
                      />
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link
                      to="/facility/$facilityId/billing/invoice/$invoiceId/print"
                      params={{ facilityId, invoiceId: invoice.id }}
                    >
                      {t("print_invoice")}
                    </Link>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </ButtonGroup>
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

  // Optional fields show only when the payment has them: a cash payment never
  // has a reference number, and either may have been left blank.
  const halfItems: DetailItem[] = [];
  if (payment.reference_number) {
    halfItems.push({
      key: "reference",
      label: t("reference_number"),
      value: payment.reference_number,
    });
  }
  if (payment.location?.name) {
    halfItems.push({
      key: "location",
      label: t("received_at"),
      value: payment.location.name,
    });
  }
  halfItems.push(
    { key: "kind", label: t("kind"), value: humanize(payment.kind) },
    {
      key: "issuer",
      label: t("issuer_type"),
      value: humanize(payment.issuer_type),
    },
  );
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
  // Shown whenever the payment has them, whatever its method.
  if (payment.tendered_amount != null && payment.tendered_amount !== "") {
    halfItems.push({
      key: "tendered",
      label: t("amount_tendered"),
      value: <MonetaryDisplay amount={payment.tendered_amount} />,
    });
  }
  if (payment.returned_amount != null && payment.returned_amount !== "") {
    halfItems.push({
      key: "returned",
      label: t("change_returned"),
      value: <MonetaryDisplay amount={payment.returned_amount} />,
    });
  }
  // Two to a row on a phone: an odd one out takes the whole row.
  if (halfItems.length % 2 === 1) {
    halfItems[halfItems.length - 1].wideOnPhone = true;
  }

  const items: DetailItem[] = [...halfItems];
  // The note always shows as saved, a transfer's included.
  if (payment.note) {
    items.push({
      key: "note",
      label: t("note"),
      value: <span className="whitespace-pre-line">{payment.note}</span>,
      wide: true,
    });
  }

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
                title={
                  <>
                    <span className="text-base font-semibold tabular-nums">
                      {invoice.number}
                    </span>
                    <Badge variant={INVOICE_STATUS_COLORS[invoice.status]}>
                      {t(invoice.status)}
                    </Badge>
                  </>
                }
                actions={
                  <ButtonGroup>
                    <TooltipLabel label={t("view_invoice")}>
                      <ButtonLink
                        variant="outline"
                        size="icon"
                        aria-label={t("view_invoice")}
                        to="/facility/$facilityId/billing/invoices/$invoiceId"
                        params={{ facilityId, invoiceId: invoice.id }}
                      >
                        <Eye aria-hidden="true" />
                      </ButtonLink>
                    </TooltipLabel>
                    <TooltipLabel label={t("print_invoice")}>
                      <ButtonLink
                        variant="outline"
                        size="icon"
                        aria-label={t("print_invoice")}
                        to="/facility/$facilityId/billing/invoice/$invoiceId/print"
                        params={{ facilityId, invoiceId: invoice.id }}
                      >
                        <Printer aria-hidden="true" />
                      </ButtonLink>
                    </TooltipLabel>
                  </ButtonGroup>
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
                total={
                  <ReceiptRow
                    label={t("invoice_total")}
                    value={<MonetaryDisplay amount={invoice.total_gross} />}
                  />
                }
                payment={
                  <ReceiptRow
                    emphasis
                    label={t(
                      payment.is_credit_note ? "this_refund" : "this_payment",
                    )}
                    value={<MonetaryDisplay amount={payment.amount} />}
                  />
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
          {payment.account && (
            // A transfer moves money between accounts: no one paid.
            <SectionFrame
              id={`${id}-paid-by`}
              heading={t(isTransfer ? "account" : "paid_by")}
            >
              <PaidByFrame
                // Without a patient, the account itself.
                name={
                  <span className="truncate">
                    {patient?.name ?? payment.account.name}
                  </span>
                }
                meta={
                  patient && (
                    <span className="tabular-nums">
                      <PatientAge patient={patient} />
                      {patient.gender && (
                        <> · {t(`GENDER__${patient.gender}`)}</>
                      )}
                    </span>
                  )
                }
                action={
                  <>
                    <span className="text-muted-foreground">
                      {t("account")}
                    </span>
                    <ShortcutBadge actionId="view-account" />
                    <ChevronRight
                      className="size-4 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </>
                }
                link={
                  <Link
                    to="/facility/$facilityId/billing/account/$accountId"
                    params={{ facilityId, accountId: payment.account.id }}
                  />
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

/** A transfer's two accounts, labelled, from → to. */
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

  const account = (label: string, link: ReactNode, arrow?: boolean) => (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 flex items-center gap-3 text-sm font-medium">
        {link}
        {/* Between the two values, side by side from sm; stacked on a
            phone, the labels alone say which way. */}
        {arrow && (
          <ArrowRight
            className="hidden size-4 shrink-0 text-muted-foreground sm:block"
            aria-hidden="true"
          />
        )}
      </dd>
    </div>
  );

  return (
    <dl className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
      {from && account(t("from_account"), from, !!to)}
      {to && account(t("to_account"), to)}
    </dl>
  );
}

/**
 * Previous / next payment in the list this one was opened from, and its
 * place there. Nothing without such a list. As tall as the back button
 * beside it, so it never moves the page.
 */
function PaymentStepper({
  facilityId,
  paymentId,
}: {
  facilityId: string;
  paymentId: string;
}) {
  const { t } = useTranslation();
  const list = usePaymentListNavigation(facilityId, paymentId);
  if (!list) return null;

  return (
    <div className="flex items-center gap-3">
      <p className="text-sm text-muted-foreground tabular-nums">
        {t("x_of_y", { current: list.position, total: list.total })}
      </p>
      <ButtonGroup>
        <TooltipLabel label={t("previous_payment")} shortcut="previous-payment">
          <Button
            variant="outline"
            size="icon-sm"
            className="hit-area-y-1.75 md:hit-area-y-0.75"
            aria-label={t("previous_payment")}
            data-shortcut-id="previous-payment"
            disabled={!list.previous}
            onClick={list.previous}
            onPointerEnter={list.prefetchPrevious}
            onFocus={list.prefetchPrevious}
          >
            <ChevronUp />
          </Button>
        </TooltipLabel>
        <TooltipLabel label={t("next_payment")} shortcut="next-payment">
          <Button
            variant="outline"
            size="icon-sm"
            className="hit-area-y-1.75 md:hit-area-y-0.75"
            aria-label={t("next_payment")}
            data-shortcut-id="next-payment"
            disabled={!list.next}
            onClick={list.next}
            onPointerEnter={list.prefetchNext}
            onFocus={list.prefetchNext}
          >
            <ChevronDown />
          </Button>
        </TooltipLabel>
      </ButtonGroup>
    </div>
  );
}

/**
 * A label in a tooltip, for an icon-only control named by `aria-label`, with
 * its shortcut's key when it has one: the control has no room for the badge.
 */
function TooltipLabel({
  label,
  shortcut,
  children,
}: {
  label: string;
  /** The control's shortcut action, as in `keyboardShortcuts.json`. */
  shortcut?: string;
  children: ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>
        {label}
        {/* Outside the control, so the engine never presses the badge. */}
        {shortcut && <ShortcutBadge actionId={shortcut} />}
      </TooltipContent>
    </Tooltip>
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
      {/* 32px, inside its 24px line; 44px to hit. */}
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
  /** The dot's colour. */
  dot: string;
  label: string;
  by: UserReadMinimal;
  at: string;
}

function PaymentTimeline({ payment }: { payment: PaymentReconciliationRead }) {
  const { t } = useTranslation();
  // Times show to the minute: a save within the minute it was recorded, by
  // the same person, changed nothing the reader can see.
  const changedAfterCreation =
    formatDateTime(payment.modified_date, DATE_TIME) !==
      formatDateTime(payment.created_date, DATE_TIME) ||
    payment.updated_by?.id !== payment.created_by?.id;

  // Newest first.
  const events: TimelineEvent[] = [];
  if (isVoid(payment.status)) {
    events.push({
      key: "status",
      dot: "bg-destructive",
      label: t(payment.status),
      by: payment.updated_by,
      at: payment.modified_date,
    });
  } else if (changedAfterCreation) {
    events.push({
      key: "modified",
      dot: "bg-muted-foreground",
      label: t("last_modified"),
      by: payment.updated_by,
      at: payment.modified_date,
    });
  }
  events.push({
    key: "recorded",
    dot: "bg-primary",
    label: t("payment_recorded"),
    by: payment.created_by,
    at: payment.created_date,
  });

  return (
    <TimelineFrame
      events={events.map((event) => ({
        key: event.key,
        dot: event.dot,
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
  const detail = (key: string): DetailItem => ({
    key,
    label: <Skeleton className="h-4 w-20" />,
    value: <TextLine className="w-28" />,
  });
  return (
    <div className="contents" aria-hidden="true">
      <HeaderFrame
        eyebrow={
          <>
            <TextLine className="w-40" />
            <Skeleton className="h-6 w-24" />
          </>
        }
        amount={<Skeleton className="h-9 w-40" />}
        date={
          <span className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
            {/* The status badge makes the date's line 24px. */}
            <span className="flex h-6 items-center gap-2">
              <Skeleton className="h-6 w-16" />
              <Skeleton className="h-3.5 w-36" />
            </span>
            {/* The copy button makes the ID's line 24px. */}
            <span className="flex h-6 items-center">
              <Skeleton className="h-3.5 w-52" />
            </span>
          </span>
        }
        actions={
          <>
            <Skeleton className="h-12 flex-1 md:h-10 lg:w-46 lg:flex-none" />
            <Skeleton className="size-12 md:size-10" />
          </>
        }
      />
      <BodyFrame
        main={
          <>
            <SectionFrame heading={<TextLine className="w-32" />}>
              <ReceiptFrame
                title={
                  <>
                    <span className="flex h-6 items-center">
                      <Skeleton className="h-4 w-32" />
                    </span>
                    <Skeleton className="h-6 w-20" />
                  </>
                }
                actions={<Skeleton className="h-12 w-24 md:h-10 md:w-20" />}
                issued={<TextLine className="w-32" />}
                total={
                  <ReceiptRow
                    label={<TextLine className="w-24" />}
                    value={<TextLine className="w-20" />}
                  />
                }
                payment={
                  <ReceiptRow
                    label={<TextLine className="w-24" />}
                    value={
                      <span className="flex h-7 items-center">
                        <Skeleton className="h-5 w-24" />
                      </span>
                    }
                  />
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
                ]}
              />
            </SectionFrame>
          </>
        }
        aside={
          <>
            <SectionFrame heading={<TextLine className="w-16" />}>
              <PaidByFrame
                name={<TextLine className="w-36" />}
                meta={<TextLine className="w-24" />}
                action={<TextLine className="w-24" />}
              />
            </SectionFrame>
            <SectionFrame heading={<TextLine className="w-32" />}>
              <TimelineFrame
                events={[
                  {
                    key: "recorded",
                    dot: "bg-muted",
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
