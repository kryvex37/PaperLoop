from datetime import timedelta
from decimal import Decimal

from django.contrib import messages
from django.contrib.auth.decorators import login_required
from django.db import transaction
from django.db.models import Count, Q, Sum
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404, redirect, render
from django.utils import timezone
from django.views.decorators.http import require_GET, require_POST
from PIL import Image

from .impact import calculate_impact_metrics
from .matching import ACTIVE_ALLOCATION_STATUSES, partner_is_eligible
from .models import (
    Collection,
    EducationalInstitution,
    PaperListing,
    RecyclingProfile,
    UserRole,
    VerificationStatus,
)

# Indicative market reference rates (BDT per kg) by paper category for sorting and display.
CATEGORY_INDICATIVE_RATES = {
    PaperListing.PaperCategory.OFFICE: Decimal("28.00"),
    PaperListing.PaperCategory.BOOKS: Decimal("24.00"),
    PaperListing.PaperCategory.CARDBOARD: Decimal("18.00"),
    PaperListing.PaperCategory.NEWS: Decimal("16.00"),
    PaperListing.PaperCategory.MIXED: Decimal("14.00"),
    PaperListing.PaperCategory.OTHER: Decimal("12.00"),
}

TIMEFRAME_OPTIONS = (
    ("1d", "1 day", timedelta(days=1)),
    ("1w", "1 week", timedelta(days=7)),
    ("1m", "1 month", timedelta(days=30)),
    ("all", "All time", None),
)

SORT_OPTIONS = (
    ("newest", "Newest"),
    ("price_asc", "Price: low to high"),
    ("price_desc", "Price: high to low"),
)


def _indicative_rate(paper_type: str) -> Decimal:
    return CATEGORY_INDICATIVE_RATES.get(paper_type, Decimal("12.00"))


def _decorate_listing(listing: PaperListing) -> PaperListing:
    rate = _indicative_rate(listing.paper_type)
    listing.indicative_rate = rate
    listing.indicative_total = (listing.quantity_kg * rate).quantize(Decimal("0.01"))
    listing.display_title = listing.category_details.strip() or listing.get_paper_type_display()
    listing.display_city = (
        listing.pickup_city
        or getattr(listing.institution, "city", "")
        or "Location on request"
    )
    return listing


@login_required
@require_GET
def marketplace_feed(request):
    query = request.GET.get("q", "").strip()
    category = request.GET.get("category", "").strip()
    timeframe = request.GET.get("timeframe", "all").strip()
    sort = request.GET.get("sort", "newest").strip()

    valid_categories = {choice[0] for choice in PaperListing.PaperCategory.choices}
    if category not in valid_categories:
        category = ""

    timeframe_map = {code: delta for code, _, delta in TIMEFRAME_OPTIONS}
    if timeframe not in timeframe_map:
        timeframe = "all"

    valid_sorts = {code for code, _ in SORT_OPTIONS}
    if sort not in valid_sorts:
        sort = "newest"

    listings_qs = (
        PaperListing.objects.filter(status=PaperListing.Status.AVAILABLE)
        .select_related("institution", "institution__user")
    )

    if query:
        listings_qs = listings_qs.filter(
            Q(category_details__icontains=query)
            | Q(description__icontains=query)
            | Q(pickup_city__icontains=query)
            | Q(pickup_country__icontains=query)
            | Q(pickup_address__icontains=query)
            | Q(paper_type__icontains=query)
            | Q(institution__user__organization_name__icontains=query)
            | Q(institution__city__icontains=query)
        )

    if category:
        listings_qs = listings_qs.filter(paper_type=category)

    delta = timeframe_map.get(timeframe)
    if delta is not None:
        listings_qs = listings_qs.filter(created_at__gte=timezone.now() - delta)

    listings = [_decorate_listing(item) for item in listings_qs.order_by("-created_at")]

    if sort == "price_asc":
        listings.sort(key=lambda item: (item.indicative_rate, -item.created_at.timestamp()))
    elif sort == "price_desc":
        listings.sort(key=lambda item: (-item.indicative_rate, -item.created_at.timestamp()))

    # Top verified institutions & recycling partners strip
    top_institutions = (
        EducationalInstitution.objects.filter(
            user__verification_status=VerificationStatus.VERIFIED,
            user__is_active=True,
        )
        .select_related("user")
        .annotate(
            listing_count=Count(
                "paper_listings",
                filter=Q(paper_listings__status__in=[PaperListing.Status.AVAILABLE, PaperListing.Status.RESERVED, PaperListing.Status.COMPLETED]),
            ),
            total_kg=Sum(
                "paper_listings__quantity_kg",
                filter=Q(paper_listings__status__in=[PaperListing.Status.AVAILABLE, PaperListing.Status.RESERVED, PaperListing.Status.COMPLETED]),
            ),
        )
        .order_by("-total_kg", "-listing_count")[:4]
    )

    top_partners = (
        RecyclingProfile.objects.filter(
            user__verification_status=VerificationStatus.VERIFIED,
            user__is_active=True,
        )
        .select_related("user")
        .annotate(
            pickup_count=Count(
                "collections",
                filter=Q(collections__status=Collection.Status.COLLECTED),
            ),
            recycled_kg=Sum(
                "collections__final_collected_quantity_kg",
                filter=Q(collections__status=Collection.Status.COLLECTED),
            ),
        )
        .order_by("-recycled_kg", "-pickup_count")[:4]
    )

    top_organizations = []
    for inst in top_institutions:
        top_organizations.append({
            "name": inst.user.organization_name or inst.user.email,
            "role_label": "Institution",
            "city": inst.city or "Verified campus",
            "metric_value": inst.total_kg or Decimal("0"),
            "metric_unit": "kg listed",
            "secondary_count": inst.listing_count or 0,
            "secondary_label": "lots",
        })
    for partner in top_partners:
        top_organizations.append({
            "name": partner.user.organization_name or partner.user.email,
            "role_label": "Recycler",
            "city": partner.service_area.splitlines()[0][:40] if partner.service_area else "Verified partner",
            "metric_value": partner.recycled_kg or Decimal("0"),
            "metric_unit": "kg recycled",
            "secondary_count": partner.pickup_count or 0,
            "secondary_label": "pickups",
        })
    top_organizations.sort(key=lambda org: (org["metric_value"], org["secondary_count"]), reverse=True)
    top_organizations = top_organizations[:6]

    # Trending batches table: aggregate available/active paper batches by institution & category
    batch_rows = (
        PaperListing.objects.filter(
            status__in=[PaperListing.Status.AVAILABLE, PaperListing.Status.RESERVED]
        )
        .values(
            "paper_type",
            "institution_id",
            "institution__user__organization_name",
            "institution__city",
        )
        .annotate(
            lots_count=Count("id"),
            total_weight=Sum("quantity_kg"),
        )
        .order_by("-total_weight", "-lots_count")[:8]
    )
    category_labels = dict(PaperListing.PaperCategory.choices)
    trending_batches = []
    for row in batch_rows:
        rate = _indicative_rate(row["paper_type"])
        trending_batches.append({
            "collection_name": category_labels.get(row["paper_type"], row["paper_type"]),
            "paper_type": row["paper_type"],
            "listed_by": row["institution__user__organization_name"] or "Verified Institution",
            "city": row["institution__city"] or "",
            "lots_count": row["lots_count"],
            "floor_rate": rate,
            "total_weight": row["total_weight"] or Decimal("0"),
        })

    recent_events = (
        Collection.objects.select_related(
            "listing",
            "listing__institution__user",
            "partner__user",
        )
        .order_by("-requested_at")[:5]
    )

    context = {
        "listings": listings,
        "total_listings": len(listings),
        "query": query,
        "selected_category": category,
        "selected_timeframe": timeframe,
        "selected_sort": sort,
        "category_choices": PaperListing.PaperCategory.choices,
        "timeframe_options": TIMEFRAME_OPTIONS,
        "sort_options": SORT_OPTIONS,
        "top_organizations": top_organizations,
        "trending_batches": trending_batches,
        "recent_events": recent_events,
    }
    return render(request, "marketplace/index.html", context)


@login_required
@require_GET
def marketplace_detail(request, pk):
    listing = get_object_or_404(
        PaperListing.objects.select_related("institution", "institution__user")
        .exclude(status__in=[PaperListing.Status.DRAFT, PaperListing.Status.CANCELLED]),
        pk=pk,
    )
    _decorate_listing(listing)

    collections = (
        listing.collections.select_related("partner__user")
        .order_by("-requested_at")
    )
    active_collection = collections.filter(
        status__in=ACTIVE_ALLOCATION_STATUSES
    ).first()
    impact = calculate_impact_metrics(listing.quantity_kg)

    can_request_pickup = (
        request.user.role == UserRole.RECYCLING_PARTNER
        and request.user.verification_status == VerificationStatus.VERIFIED
        and listing.status == PaperListing.Status.AVAILABLE
        and active_collection is None
    )
    is_owner = (
        request.user.role == UserRole.EDUCATIONAL_INSTITUTION
        and listing.institution.user_id == request.user.id
    )

    context = {
        "listing": listing,
        "collections": collections,
        "active_collection": active_collection,
        "impact": impact,
        "can_request_pickup": can_request_pickup,
        "is_owner": is_owner,
    }
    return render(request, "marketplace/detail.html", context)


@login_required
@require_GET
def marketplace_listing_photo(request, pk):
    listing = get_object_or_404(
        PaperListing.objects.exclude(status__in=[PaperListing.Status.DRAFT, PaperListing.Status.CANCELLED]),
        pk=pk,
    )
    if not listing.photo:
        raise Http404
    photo_file = listing.photo.open("rb")
    with Image.open(photo_file) as image:
        content_type = Image.MIME.get(image.format, "application/octet-stream")
    photo_file.seek(0)
    response = FileResponse(photo_file, content_type=content_type)
    response["Content-Disposition"] = "inline"
    response["X-Content-Type-Options"] = "nosniff"
    response["Cache-Control"] = "private, max-age=300"
    return response


@login_required
@require_POST
def marketplace_request_pickup(request, pk):
    if request.user.role != UserRole.RECYCLING_PARTNER or request.user.verification_status != VerificationStatus.VERIFIED:
        messages.error(request, "Only verified recycling partners can request a pickup.")
        return redirect("marketplace_detail", pk=pk)

    partner, _ = RecyclingProfile.objects.get_or_create(user=request.user)

    with transaction.atomic():
        listing = get_object_or_404(
            PaperListing.objects.select_for_update().select_related("institution__user"),
            pk=pk,
        )
        if listing.status != PaperListing.Status.AVAILABLE:
            messages.error(request, "This listing is no longer available for pickup.")
            return redirect("marketplace_detail", pk=pk)

        if listing.collections.filter(status__in=ACTIVE_ALLOCATION_STATUSES).exists():
            messages.error(request, "A pickup request is already active for this listing.")
            return redirect("marketplace_detail", pk=pk)

        pending_load_kg = (
            Collection.objects.filter(
                partner=partner,
                status__in=ACTIVE_ALLOCATION_STATUSES,
            ).aggregate(total=Sum("listing__quantity_kg"))["total"]
            or 0
        )
        if not partner_is_eligible(partner, listing, pending_load_kg):
            messages.error(
                request,
                "Your recycling profile does not currently match this listing's paper type or remaining capacity.",
            )
            return redirect("marketplace_detail", pk=pk)

        collection = Collection.objects.create(
            listing=listing,
            partner=partner,
            status=Collection.Status.REQUESTED,
            estimated_quantity_kg=listing.quantity_kg,
            notes=request.POST.get("notes", "").strip(),
        )
        listing.status = PaperListing.Status.RESERVED
        listing.save(update_fields=["status", "updated_at"])

    messages.success(
        request,
        f"Pickup request #{collection.pk} submitted for {listing.institution.user.organization_name}.",
    )
    return redirect("marketplace_detail", pk=pk)
