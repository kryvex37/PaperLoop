"""Live, permission-aware data for the Django admin home page."""

from datetime import date, datetime, time

from django.db.models import Count, Sum
from django.db.models.functions import TruncMonth
from django.urls import reverse
from django.utils import timezone

from .models import (
    Collection,
    EducationalInstitution,
    PaperListing,
    RecyclingProfile,
    Transaction,
    User,
    UserRole,
    VerificationStatus,
    WasteRecord,
    PUBLIC_REGISTRATION_ROLES,
)


def _month_starts(today, count=12):
    current = date(today.year, today.month, 1)
    months = []
    for offset in reversed(range(count)):
        month_index = current.year * 12 + current.month - 1 - offset
        year, month_zero = divmod(month_index, 12)
        months.append(date(year, month_zero + 1, 1))
    return months


def _month_group(queryset, field, start):
    start_at = timezone.make_aware(datetime.combine(start, time.min))
    rows = (
        queryset.filter(**{f"{field}__gte": start_at})
        .annotate(bucket=TruncMonth(field, tzinfo=timezone.get_current_timezone()))
        .values("bucket")
        .annotate(total=Count("pk"))
    )
    return {(row["bucket"].year, row["bucket"].month): row["total"] for row in rows}


def _sparkline(values, width=120, height=38):
    if len(values) < 2:
        values = [0, *values]
    maximum = max(values) or 1
    points = []
    for index, value in enumerate(values):
        x = 4 + index * (width - 8) / (len(values) - 1)
        y = height - 4 - (value / maximum) * (height - 10)
        points.append(f"{x:.1f},{y:.1f}")
    return "M" + " L".join(points)


def _trend(current, previous):
    if previous == 0:
        return ("New this month", "up") if current else ("No change", "flat")
    percent = round((current - previous) * 100 / previous)
    direction = "up" if percent > 0 else "down" if percent < 0 else "flat"
    return f"{'+' if percent > 0 else ''}{percent}% vs previous month", direction


def _can_view(user, model):
    opts = model._meta
    return user.has_perm(f"{opts.app_label}.view_{opts.model_name}") or user.has_perm(
        f"{opts.app_label}.change_{opts.model_name}"
    )


def admin_dashboard_context(request):
    """Add live dashboard metrics only to the admin index response."""
    match = request.resolver_match
    if not (
        request.user.is_authenticated
        and request.user.is_staff
        and match
        and match.namespace == "admin"
        and match.url_name == "index"
    ):
        return {}

    can = {model: _can_view(request.user, model) for model in (
        Collection, EducationalInstitution, PaperListing, RecyclingProfile,
        Transaction, User, WasteRecord,
    )}
    today = timezone.localdate()
    months = _month_starts(today)
    month_keys = [(month.year, month.month) for month in months]
    previous_key, current_key = month_keys[-2:]

    collections = Collection.objects.all() if can[Collection] else Collection.objects.none()
    listings = PaperListing.objects.all() if can[PaperListing] else PaperListing.objects.none()
    institutions = EducationalInstitution.objects.all() if can[EducationalInstitution] else EducationalInstitution.objects.none()
    recyclers = RecyclingProfile.objects.filter(
        user__verification_status=VerificationStatus.VERIFIED,
        user__is_active=True,
    ) if can[RecyclingProfile] else RecyclingProfile.objects.none()
    transactions = Transaction.objects.all() if can[Transaction] else Transaction.objects.none()
    users = User.objects.all() if can[User] else User.objects.none()
    waste_records = WasteRecord.objects.all() if can[WasteRecord] else WasteRecord.objects.none()

    collection_months = _month_group(collections, "requested_at", months[0]) if can[Collection] else {}
    listing_months = _month_group(listings, "created_at", months[0]) if can[PaperListing] else {}
    institution_months = _month_group(institutions, "created_at", months[0]) if can[EducationalInstitution] else {}
    recycler_months = _month_group(
        User.objects.filter(
            role=UserRole.RECYCLING_PARTNER,
            verification_status=VerificationStatus.VERIFIED,
            is_active=True,
            verified_at__isnull=False,
        ), "verified_at", months[0]
    ) if can[User] and can[RecyclingProfile] else {}
    pending_users = users.filter(
        verification_status=VerificationStatus.PENDING,
        role__in=PUBLIC_REGISTRATION_ROLES,
    )
    pending_months = _month_group(pending_users, "date_joined", months[0]) if can[User] else {}
    transaction_months = _month_group(transactions, "completed_at", months[0]) if can[Transaction] else {}

    series = {
        "collections": [collection_months.get(key, 0) for key in month_keys],
        "listings": [listing_months.get(key, 0) for key in month_keys],
        "transactions": [transaction_months.get(key, 0) for key in month_keys],
    }

    chart_max = max([1, *(value for values in series.values() for value in values)])

    def series_path(values):
        peak = chart_max
        points = []
        for index, value in enumerate(values):
            x = 18 + index * 684 / max(1, len(values) - 1)
            y = 206 - value / peak * 174
            points.append(f"{x:.1f},{y:.1f}")
        return "M" + " L".join(points)

    def metric(label, value, subtext, trend, values, icon, href):
        trend_text, trend_direction = trend
        return {
            "label": label,
            "value": value,
            "subtext": subtext,
            "trend": trend_text,
            "trend_direction": trend_direction,
            "sparkline": _sparkline(values[-6:]),
            "icon": icon,
            "url": href,
        }

    collection_total = collections.count() if can[Collection] else 0
    listing_total = listings.count() if can[PaperListing] else 0
    institution_total = institutions.count() if can[EducationalInstitution] else 0
    recycler_total = recyclers.count() if can[RecyclingProfile] else 0
    pending_total = pending_users.count() if can[User] else 0
    transaction_total = transactions.count() if can[Transaction] else 0

    collection_listing_monthly = [
        series["collections"][i] + series["listings"][i] for i in range(len(month_keys))
    ]
    collection_listing_current = collection_listing_monthly[-1]
    collection_listing_previous = collection_listing_monthly[-2]
    collection_listing_subtext = (
        f"{collection_total} collections · {listing_total} listings"
        if can[Collection] and can[PaperListing]
        else f"{collection_total} collections" if can[Collection]
        else f"{listing_total} listings"
    )
    metrics = []
    if can[Collection] or can[PaperListing]:
        metrics.append(metric(
            "Collections & listings", collection_total + listing_total,
            collection_listing_subtext,
            _trend(collection_listing_current, collection_listing_previous),
            collection_listing_monthly, "boxes",
            reverse("admin:accounts_collection_changelist" if can[Collection] else "admin:accounts_paperlisting_changelist"),
        ))
    if can[EducationalInstitution]:
        metrics.append(metric(
            "Educational institutions", institution_total, "Registered institution records",
            _trend(institution_months.get(current_key, 0), institution_months.get(previous_key, 0)),
            [institution_months.get(key, 0) for key in month_keys], "school",
            reverse("admin:accounts_educationalinstitution_changelist"),
        ))
    if can[RecyclingProfile]:
        metrics.append(metric(
            "Verified recyclers", recycler_total, "Active, verified partner profiles",
            _trend(recycler_months.get(current_key, 0), recycler_months.get(previous_key, 0)),
            [recycler_months.get(key, 0) for key in month_keys], "recycle",
            reverse("admin:accounts_recyclingprofile_changelist"),
        ))
    if can[User]:
        metrics.append(metric(
            "Pending reviews", pending_total,
            f"{transaction_total} transactions recorded" if can[Transaction] else "Organization accounts awaiting review",
            _trend(pending_months.get(current_key, 0), pending_months.get(previous_key, 0)),
            [pending_months.get(key, 0) for key in month_keys], "clipboard-check",
            reverse("admin:accounts_user_changelist") + "?verification_status__exact=pending",
        ))
    chart_lines = [
        {"name": "Collections", "key": "collections", "values": ",".join(map(str, series["collections"])), "path": series_path(series["collections"]), "color": "primary"},
        {"name": "Listings", "key": "listings", "values": ",".join(map(str, series["listings"])), "path": series_path(series["listings"]), "color": "secondary"},
        {"name": "Transactions", "key": "transactions", "values": ",".join(map(str, series["transactions"])), "path": series_path(series["transactions"]), "color": "tertiary"},
    ]
    chart_ticks = [
        {"month": month.strftime("%b"), "key": f"{month.year}-{month.month:02d}", "index": i}
        for i, month in enumerate(months)
    ]
    activity_bars = [
        {
            "month": month.strftime("%b"),
            "key": f"{month.year}-{month.month:02d}",
            "index": i,
            "value": series["transactions"][i],
            "height": max(5, round(series["transactions"][i] * 100 / max(1, max(series["transactions"])))) if series["transactions"][i] else 3,
            "active": i == len(months) - 1,
        }
        for i, month in enumerate(months)
    ]

    recent = []
    if can[Transaction]:
        for transaction in transactions.select_related(
            "collection__listing__institution__user", "collection__partner__user"
        )[:8]:
            recent.append({
                "label": transaction.collection.listing.institution.user.organization_name or transaction.collection.listing.institution.user.email,
                "kind": "Transaction",
                "date": transaction.completed_at,
                "status": "Completed",
                "amount": f"{transaction.quantity_kg:,.0f} kg",
                "url": reverse("admin:accounts_transaction_change", args=(transaction.pk,)),
                "icon": "receipt-text",
            })
    if can[User]:
        for account in users.filter(
            verification_status=VerificationStatus.PENDING,
            role__in=(UserRole.EDUCATIONAL_INSTITUTION, UserRole.RECYCLING_PARTNER),
        ).order_by("-date_joined")[:8]:
            recent.append({
                "label": account.organization_name or account.email,
                "kind": account.get_role_display(),
                "date": account.date_joined,
                "status": "Pending",
                "amount": "Review",
                "url": reverse("admin:accounts_user_change", args=(account.pk,)),
                "icon": "school",
            })
    recent.sort(key=lambda item: item["date"] or timezone.now(), reverse=True)

    top_entities = []
    if can[EducationalInstitution]:
        for institution in institutions.select_related("user").annotate(
            activity_count=Count("paper_listings", distinct=True)
        ).order_by("-activity_count", "user__organization_name")[:3]:
            top_entities.append({
                "name": institution.user.organization_name or institution.user.email,
                "type": "Institution",
                "count": institution.activity_count,
                "href": reverse("admin:accounts_educationalinstitution_change", args=(institution.pk,)),
                "icon": "school",
            })
    if can[RecyclingProfile]:
        for profile in recyclers.select_related("user").annotate(
            activity_count=Count("collections", distinct=True)
        ).order_by("-activity_count", "user__organization_name")[:3]:
            top_entities.append({
                "name": profile.user.organization_name or profile.user.email,
                "type": "Recycler",
                "count": profile.activity_count,
                "href": reverse("admin:accounts_recyclingprofile_change", args=(profile.pk,)),
                "icon": "recycle",
            })
    top_entities.sort(key=lambda item: item["count"], reverse=True)

    waste_rows = list(
        waste_records.values("paper_grade").annotate(weight=Sum("actual_weight_kg"))
        .order_by("-weight")
    ) if can[WasteRecord] else []
    waste_total = sum((row["weight"] or 0 for row in waste_rows), start=0)
    if len(waste_rows) > 4:
        waste_rows = [*waste_rows[:3], {
            "paper_grade": "other",
            "weight": sum((row["weight"] or 0 for row in waste_rows[3:]), start=0),
        }]
    palette = ("primary", "secondary", "tertiary", "quaternary")
    waste_breakdown = []
    donut_segments = []
    cursor = 0.0
    for index, row in enumerate(waste_rows):
        weight = float(row["weight"] or 0)
        percent = (weight * 100 / float(waste_total)) if waste_total else 0
        end = cursor + percent
        waste_breakdown.append({
            "label": "Other categories" if row["paper_grade"] == "other" else dict(PaperListing.PaperCategory.choices).get(row["paper_grade"], row["paper_grade"]),
            "weight": f"{weight:,.0f} kg",
            "percent": round(percent),
            "color": palette[index],
        })
        donut_segments.append(f"var(--admin-chart-{index + 1}) {cursor:.2f}% {end:.2f}%")
        cursor = end
    donut_style = "conic-gradient(" + ", ".join(donut_segments) + ")" if donut_segments else "var(--color-section-bg)"

    if pending_total and can[User]:
        insight = f"{pending_total} organization account{'s' if pending_total != 1 else ''} waiting for verification."
        insight_url = reverse("admin:accounts_user_changelist") + "?verification_status__exact=pending"
    elif can[Transaction]:
        insight = f"No organization reviews are waiting. {transaction_total} transactions are available in the register."
        insight_url = reverse("admin:accounts_transaction_changelist")
    else:
        insight = f"{institution_total} institutions and {recycler_total} verified recyclers are currently in the network."
        insight_url = reverse("admin:index")

    return {
        "admin_dashboard": {
            "metrics": metrics,
            "months": chart_ticks,
            "chart_lines": chart_lines,
            "chart_max": chart_max,
            "activity_bars": activity_bars,
            "activity_collection_total": sum(series["collections"][-6:]),
            "activity_transaction_total": sum(series["transactions"][-6:]),
            "activity_collection_values": ",".join(map(str, series["collections"])),
            "activity_transaction_values": ",".join(map(str, series["transactions"])),
            "recent": recent[:8],
            "top_entities": top_entities[:5],
            "waste_breakdown": waste_breakdown,
            "waste_total": f"{float(waste_total):,.0f}",
            "donut_style": donut_style,
            "insight": insight,
            "insight_url": insight_url,
            "can_users": can[User],
            "can_transactions": can[Transaction],
            "can_institutions": can[EducationalInstitution],
            "can_recyclers": can[RecyclingProfile],
            "permission_empty": not any(can.values()),
        }
    }
