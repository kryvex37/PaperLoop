from datetime import timedelta
from decimal import Decimal

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from accounts.models import (
    Collection,
    EducationalInstitution,
    PaperListing,
    RecyclingProfile,
    Transaction,
    User,
    UserRole,
    VerificationStatus,
)

INSTITUTIONS_DATA = [
    {
        "email": "seed.diu@paperloop.local",
        "organization_name": "Daffodil International University",
        "contact_name": "Tariqul Islam",
        "phone": "+8801711001001",
        "institution_type": "Private University",
        "registration_number": "INST-BD-1001",
        "address": "Daffodil Smart City, Birulia, Savar",
        "city": "Savar, Dhaka",
        "latitude": 23.8769,
        "longitude": 90.3202,
        "student_count": 18500,
    },
    {
        "email": "seed.nsu@paperloop.local",
        "organization_name": "North South Campus Archive",
        "contact_name": "Farhana Rahman",
        "phone": "+8801711001002",
        "institution_type": "Private University",
        "registration_number": "INST-BD-1002",
        "address": "Plot 15, Block B, Bashundhara R/A",
        "city": "Dhaka",
        "latitude": 23.8151,
        "longitude": 90.4255,
        "student_count": 21000,
    },
    {
        "email": "seed.dmc@paperloop.local",
        "organization_name": "Dhaka Model College",
        "contact_name": "Mahmudul Hasan",
        "phone": "+8801711001003",
        "institution_type": "Higher Secondary College",
        "registration_number": "INST-BD-1003",
        "address": "House 42, Mirpur Road, Dhanmondi",
        "city": "Dhaka",
        "latitude": 23.7461,
        "longitude": 90.3742,
        "student_count": 3200,
    },
    {
        "email": "seed.nph@paperloop.local",
        "organization_name": "Narayanganj Polytechnic Hub",
        "contact_name": "Kamrul Ahsan",
        "phone": "+8801711001004",
        "institution_type": "Polytechnic Institute",
        "registration_number": "INST-BD-1004",
        "address": "Chashara Link Road, Fatullah",
        "city": "Narayanganj",
        "latitude": 23.6238,
        "longitude": 90.5000,
        "student_count": 4100,
    },
    {
        "email": "seed.uca@paperloop.local",
        "organization_name": "Uttara Central Academy",
        "contact_name": "Nusrat Jahan",
        "phone": "+8801711001005",
        "institution_type": "School & College",
        "registration_number": "INST-BD-1005",
        "address": "Sector 7, Sonargaon Janapath, Uttara",
        "city": "Dhaka",
        "latitude": 23.8759,
        "longitude": 90.3795,
        "student_count": 2650,
    },
    {
        "email": "seed.ssac@paperloop.local",
        "organization_name": "Savar Science & Arts College",
        "contact_name": "Rafiqul Alam",
        "phone": "+8801711001006",
        "institution_type": "Degree College",
        "registration_number": "INST-BD-1006",
        "address": "Thana Stand, Dhaka-Aricha Highway, Savar",
        "city": "Savar, Dhaka",
        "latitude": 23.8583,
        "longitude": 90.2667,
        "student_count": 3800,
    },
    {
        "email": "seed.ctg@paperloop.local",
        "organization_name": "Chattogram Port City Institute",
        "contact_name": "Sajjad Hossain",
        "phone": "+8801711001007",
        "institution_type": "Technical University",
        "registration_number": "INST-BD-1007",
        "address": "Nasirabad Housing Society, CDA Avenue",
        "city": "Chattogram",
        "latitude": 22.3569,
        "longitude": 91.7832,
        "student_count": 6400,
    },
    {
        "email": "seed.khl@paperloop.local",
        "organization_name": "Khulna Sundarban Academic Trust",
        "contact_name": "Anisur Rahman",
        "phone": "+8801711001008",
        "institution_type": "Public College",
        "registration_number": "INST-BD-1008",
        "address": "Boyra Main Road, Sonadanga",
        "city": "Khulna",
        "latitude": 22.8456,
        "longitude": 89.5403,
        "student_count": 4900,
    },
    {
        "email": "seed.syl@paperloop.local",
        "organization_name": "Sylhet Tea Valley Academy",
        "contact_name": "Tahmina Begum",
        "phone": "+8801711001009",
        "institution_type": "School & College",
        "registration_number": "INST-BD-1009",
        "address": "Zindabazar Academic Lane, Amberkhana",
        "city": "Sylhet",
        "latitude": 24.8949,
        "longitude": 91.8687,
        "student_count": 2900,
    },
    {
        "email": "seed.motijheel@paperloop.local",
        "organization_name": "Motijheel Commerce & Exam Center",
        "contact_name": "Shafiqul Karim",
        "phone": "+8801711001010",
        "institution_type": "Examination & Training Center",
        "registration_number": "INST-BD-1010",
        "address": "18 Dilkusha C/A, Motijheel",
        "city": "Dhaka",
        "latitude": 23.7330,
        "longitude": 90.4172,
        "student_count": 5500,
    },
]

RECYCLERS_DATA = [
    {
        "email": "seed.bashundhara@paperloop.local",
        "organization_name": "Bashundhara Eco Recyclers",
        "contact_name": "Imran Chowdhury",
        "phone": "+8801811002001",
        "accepted_paper_types": [
            PaperListing.PaperCategory.OFFICE,
            PaperListing.PaperCategory.BOOKS,
            PaperListing.PaperCategory.CARDBOARD,
            PaperListing.PaperCategory.MIXED,
        ],
        "service_area": "Dhaka, Savar, Gazipur",
        "maximum_capacity": Decimal("25000.00"),
        "latitude": 23.8190,
        "longitude": 90.4520,
        "historical_fulfillment_rate": 0.96,
        "average_rating": 4.9,
        "price_competitiveness": 1.12,
    },
    {
        "email": "seed.padma@paperloop.local",
        "organization_name": "Padma Paper Recovery",
        "contact_name": "Mehedi Hasan",
        "phone": "+8801811002002",
        "accepted_paper_types": [
            PaperListing.PaperCategory.OFFICE,
            PaperListing.PaperCategory.NEWS,
            PaperListing.PaperCategory.MIXED,
        ],
        "service_area": "Dhaka, Narayanganj, Munshiganj",
        "maximum_capacity": Decimal("18000.00"),
        "latitude": 23.7104,
        "longitude": 90.4074,
        "historical_fulfillment_rate": 0.92,
        "average_rating": 4.7,
        "price_competitiveness": 1.08,
    },
    {
        "email": "seed.bengalfiber@paperloop.local",
        "organization_name": "Bengal Fiber Hub",
        "contact_name": "Rubel Mia",
        "phone": "+8801811002003",
        "accepted_paper_types": [
            PaperListing.PaperCategory.CARDBOARD,
            PaperListing.PaperCategory.BOOKS,
            PaperListing.PaperCategory.OTHER,
        ],
        "service_area": "Savar, Dhaka, Ashulia",
        "maximum_capacity": Decimal("22000.00"),
        "latitude": 23.8510,
        "longitude": 90.2680,
        "historical_fulfillment_rate": 0.94,
        "average_rating": 4.8,
        "price_competitiveness": 1.05,
    },
    {
        "email": "seed.meghna@paperloop.local",
        "organization_name": "Meghna Circular Partners",
        "contact_name": "Zahirul Islam",
        "phone": "+8801811002004",
        "accepted_paper_types": [
            PaperListing.PaperCategory.OFFICE,
            PaperListing.PaperCategory.BOOKS,
            PaperListing.PaperCategory.NEWS,
            PaperListing.PaperCategory.CARDBOARD,
            PaperListing.PaperCategory.MIXED,
            PaperListing.PaperCategory.OTHER,
        ],
        "service_area": "Narayanganj, Dhaka, Narsingdi",
        "maximum_capacity": Decimal("30000.00"),
        "latitude": 23.6350,
        "longitude": 90.5120,
        "historical_fulfillment_rate": 0.95,
        "average_rating": 4.85,
        "price_competitiveness": 1.15,
    },
    {
        "email": "seed.karnaphuli@paperloop.local",
        "organization_name": "Karnaphuli Pulp & Paper",
        "contact_name": "Sohel Rana",
        "phone": "+8801811002005",
        "accepted_paper_types": [
            PaperListing.PaperCategory.OFFICE,
            PaperListing.PaperCategory.CARDBOARD,
            PaperListing.PaperCategory.MIXED,
        ],
        "service_area": "Chattogram, Sitakunda, Cox's Bazar",
        "maximum_capacity": Decimal("28000.00"),
        "latitude": 22.3475,
        "longitude": 91.8123,
        "historical_fulfillment_rate": 0.91,
        "average_rating": 4.6,
        "price_competitiveness": 1.10,
    },
    {
        "email": "seed.rupganj@paperloop.local",
        "organization_name": "Rupganj Bulk Collectors",
        "contact_name": "Habibur Rahman",
        "phone": "+8801811002006",
        "accepted_paper_types": [
            PaperListing.PaperCategory.BOOKS,
            PaperListing.PaperCategory.NEWS,
            PaperListing.PaperCategory.CARDBOARD,
            PaperListing.PaperCategory.OTHER,
        ],
        "service_area": "Narayanganj, Rupganj, Dhaka",
        "maximum_capacity": Decimal("20000.00"),
        "latitude": 23.7900,
        "longitude": 90.5200,
        "historical_fulfillment_rate": 0.89,
        "average_rating": 4.5,
        "price_competitiveness": 1.03,
    },
    {
        "email": "seed.khulnaeco@paperloop.local",
        "organization_name": "Khulna Green Pulp Mills",
        "contact_name": "Monirul Islam",
        "phone": "+8801811002007",
        "accepted_paper_types": [
            PaperListing.PaperCategory.OFFICE,
            PaperListing.PaperCategory.BOOKS,
            PaperListing.PaperCategory.MIXED,
        ],
        "service_area": "Khulna, Jashore, Satkhira",
        "maximum_capacity": Decimal("16000.00"),
        "latitude": 22.8200,
        "longitude": 89.5500,
        "historical_fulfillment_rate": 0.90,
        "average_rating": 4.6,
        "price_competitiveness": 1.06,
    },
    {
        "email": "seed.sylhetrec@paperloop.local",
        "organization_name": "Sylhet Surma Paper Loop",
        "contact_name": "Nayeem Ahmed",
        "phone": "+8801811002008",
        "accepted_paper_types": [
            PaperListing.PaperCategory.OFFICE,
            PaperListing.PaperCategory.NEWS,
            PaperListing.PaperCategory.CARDBOARD,
            PaperListing.PaperCategory.MIXED,
        ],
        "service_area": "Sylhet, Moulvibazar, Habiganj",
        "maximum_capacity": Decimal("15000.00"),
        "latitude": 24.9045,
        "longitude": 91.8611,
        "historical_fulfillment_rate": 0.93,
        "average_rating": 4.75,
        "price_competitiveness": 1.09,
    },
]

CATEGORY_TEMPLATES = [
    (PaperListing.PaperCategory.OFFICE, "Sorted White A4 Office Paper", "Clean single/double-sided printed A4 sheets from exam and admin offices."),
    (PaperListing.PaperCategory.BOOKS, "Bound Textbooks & Answer Scripts", "Stacked notebooks, past answer scripts, and de-spined reference books."),
    (PaperListing.PaperCategory.CARDBOARD, "Flattened Corrugated Cartons", "Dry bundled shipping cartons from campus library and lab deliveries."),
    (PaperListing.PaperCategory.NEWS, "Campus Periodicals & Newspapers", "Sorted daily newspapers, bulletins, and glossy academic magazines."),
    (PaperListing.PaperCategory.MIXED, "Mixed Classroom & Print Room Paper", "Assorted clean classroom handouts, drafts, and unbleached paper sheets."),
    (PaperListing.PaperCategory.OTHER, "Archive Folders & Kraft Packaging", "Manila folders, kraft sleeves, and specialty packaging paper."),
]


class Command(BaseCommand):
    help = "Idempotently seed realistic Institutions, Recyclers, 100 PaperListings, and Pending/Ongoing/Completed deals."

    @transaction.atomic
    def handle(self, *args, **options):
        now = timezone.now()
        today = timezone.localdate()

        institutions = []
        for item in INSTITUTIONS_DATA:
            user, _ = User.objects.update_or_create(
                email=item["email"],
                defaults={
                    "role": UserRole.EDUCATIONAL_INSTITUTION,
                    "organization_name": item["organization_name"],
                    "contact_name": item["contact_name"],
                    "phone": item["phone"],
                    "verification_status": VerificationStatus.VERIFIED,
                    "verified_at": now,
                    "is_active": True,
                },
            )
            if not user.has_usable_password():
                user.set_password("PaperLoopSeed123!")
                user.save(update_fields=["password"])

            inst, _ = EducationalInstitution.objects.update_or_create(
                user=user,
                defaults={
                    "institution_type": item["institution_type"],
                    "registration_number": item["registration_number"],
                    "address": item["address"],
                    "city": item["city"],
                    "country": "Bangladesh",
                    "latitude": item["latitude"],
                    "longitude": item["longitude"],
                    "student_count": item["student_count"],
                },
            )
            institutions.append(inst)

        partners = []
        for item in RECYCLERS_DATA:
            user, _ = User.objects.update_or_create(
                email=item["email"],
                defaults={
                    "role": UserRole.RECYCLING_PARTNER,
                    "organization_name": item["organization_name"],
                    "contact_name": item["contact_name"],
                    "phone": item["phone"],
                    "verification_status": VerificationStatus.VERIFIED,
                    "verified_at": now,
                    "is_active": True,
                },
            )
            if not user.has_usable_password():
                user.set_password("PaperLoopSeed123!")
                user.save(update_fields=["password"])

            partner, _ = RecyclingProfile.objects.update_or_create(
                user=user,
                defaults={
                    "accepted_paper_types": item["accepted_paper_types"],
                    "service_area": item["service_area"],
                    "capacity_kg_per_month": item["maximum_capacity"],
                    "maximum_capacity": item["maximum_capacity"],
                    "current_allocated_load": Decimal("0.00"),
                    "capacity_unit": RecyclingProfile.CapacityUnit.KILOGRAM,
                    "capacity_period": RecyclingProfile.CapacityPeriod.MONTH,
                    "collection_available": True,
                    "latitude": item["latitude"],
                    "longitude": item["longitude"],
                    "historical_fulfillment_rate": item["historical_fulfillment_rate"],
                    "average_rating": item["average_rating"],
                    "price_competitiveness": item["price_competitiveness"],
                },
            )
            partners.append(partner)

        # Create/update 100 PaperListings:
        # 0..59   -> available (60)
        # 60..69  -> reserved + Collection REQUESTED (10 Pending)
        # 70..79  -> reserved + Collection ACCEPTED/SCHEDULED (10 Ongoing)
        # 80..99  -> completed + Collection COLLECTED + Transaction (20 Completed)
        listings = []
        partner_loads = {p.pk: Decimal("0.00") for p in partners}

        for idx in range(100):
            inst = institutions[idx % len(institutions)]
            cat_code, cat_title, cat_desc = CATEGORY_TEMPLATES[idx % len(CATEGORY_TEMPLATES)]
            lot_number = idx + 1
            details = f"{cat_title} · Lot #{lot_number:03d}"
            quantity_kg = Decimal(str(120 + ((idx * 37) % 880)))

            if idx < 60:
                listing_status = PaperListing.Status.AVAILABLE
            elif idx < 80:
                listing_status = PaperListing.Status.RESERVED
            else:
                listing_status = PaperListing.Status.COMPLETED

            created_offset = timedelta(days=(idx % 45), hours=(idx % 12))
            listing, _ = PaperListing.objects.update_or_create(
                institution=inst,
                category_details=details,
                defaults={
                    "paper_type": cat_code,
                    "quantity_kg": quantity_kg,
                    "description": f"{cat_desc} Packed and weighed at {inst.user.organization_name} ({inst.city}).",
                    "pickup_address": inst.address,
                    "pickup_city": inst.city,
                    "pickup_country": "Bangladesh",
                    "available_from": today - timedelta(days=2),
                    "available_until": today + timedelta(days=14 + (idx % 20)),
                    "status": listing_status,
                },
            )
            PaperListing.objects.filter(pk=listing.pk).update(created_at=now - created_offset)
            listings.append(listing)

            # Attach Collection & Transaction workflows for idx 60..99
            if idx >= 60:
                partner = partners[idx % len(partners)]
                if idx < 70:
                    col_status = Collection.Status.REQUESTED
                    scheduled_for = None
                    collected_at = None
                    final_qty = None
                    note = f"Pending pickup approval for Lot #{lot_number:03d}."
                elif idx < 75:
                    col_status = Collection.Status.ACCEPTED
                    scheduled_for = now + timedelta(days=2)
                    collected_at = None
                    final_qty = None
                    note = f"Accepted by {partner.user.organization_name}; truck assignment in progress."
                elif idx < 80:
                    col_status = Collection.Status.SCHEDULED
                    scheduled_for = now + timedelta(days=1)
                    collected_at = None
                    final_qty = None
                    note = f"Pickup scheduled with {partner.user.organization_name}."
                else:
                    col_status = Collection.Status.COLLECTED
                    scheduled_for = now - timedelta(days=3 + (idx % 10))
                    collected_at = now - timedelta(days=2 + (idx % 10))
                    final_qty = quantity_kg
                    note = f"Completed recovery & verified weight for Lot #{lot_number:03d}."

                if col_status in (
                    Collection.Status.REQUESTED,
                    Collection.Status.ACCEPTED,
                    Collection.Status.SCHEDULED,
                ):
                    partner_loads[partner.pk] += quantity_kg

                col, _ = Collection.objects.update_or_create(
                    listing=listing,
                    defaults={
                        "partner": partner,
                        "status": col_status,
                        "estimated_quantity_kg": quantity_kg,
                        "final_collected_quantity_kg": final_qty,
                        "scheduled_for": scheduled_for,
                        "collected_at": collected_at,
                        "notes": note,
                    },
                )

                if col_status == Collection.Status.COLLECTED:
                    Transaction.objects.update_or_create(
                        collection=col,
                        defaults={
                            "quantity_kg": final_qty,
                            "completed_at": collected_at,
                            "reference": f"SEED-TXN-{lot_number:04d}",
                            "notes": f"Settled paper recovery transfer between {inst.user.organization_name} and {partner.user.organization_name}.",
                        },
                    )

        for partner in partners:
            load = min(partner_loads[partner.pk], partner.maximum_capacity or Decimal("0.00"))
            RecyclingProfile.objects.filter(pk=partner.pk).update(current_allocated_load=load)

        self.stdout.write(
            self.style.SUCCESS(
                "Seeded test data successfully: "
                f"Institutions={EducationalInstitution.objects.filter(user__email__startswith='seed.').count()}, "
                f"Recyclers={RecyclingProfile.objects.filter(user__email__startswith='seed.').count()}, "
                f"Products={PaperListing.objects.filter(institution__user__email__startswith='seed.').count()}, "
                f"Pending={Collection.objects.filter(listing__institution__user__email__startswith='seed.', status=Collection.Status.REQUESTED).count()}, "
                f"Ongoing={Collection.objects.filter(listing__institution__user__email__startswith='seed.', status__in=[Collection.Status.ACCEPTED, Collection.Status.SCHEDULED]).count()}, "
                f"Completed={Transaction.objects.filter(reference__startswith='SEED-TXN-').count()}."
            )
        )
