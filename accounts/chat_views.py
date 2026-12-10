import json

from django.contrib import messages
from django.contrib.auth.decorators import login_required
from django.db.models import Count, Prefetch, Q
from django.http import HttpResponseForbidden, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.utils import timezone
from django.views.decorators.http import require_GET, require_POST

from .models import (
    ChatMessage,
    ChatThread,
    PaperListing,
    User,
    UserRole,
    can_users_chat,
)


def _is_ajax(request):
    return (
        request.headers.get("X-Requested-With") == "XMLHttpRequest"
        or "application/json" in request.headers.get("Accept", "")
        or request.content_type == "application/json"
    )


def _user_role_badge(user):
    if user.role == UserRole.PLATFORM_ADMIN or user.is_staff or user.is_superuser:
        return "Admin"
    if user.role == UserRole.EDUCATIONAL_INSTITUTION:
        return "Institution"
    if user.role == UserRole.RECYCLING_PARTNER:
        return "Recycler"
    return "User"


def _user_display_name(user):
    return user.organization_name or user.contact_name or user.email


def _eligible_contacts_queryset(user):
    base = User.objects.filter(is_active=True).exclude(pk=user.pk)
    if user.role == UserRole.PLATFORM_ADMIN or user.is_staff or user.is_superuser:
        return base.filter(
            Q(role__in=[UserRole.EDUCATIONAL_INSTITUTION, UserRole.RECYCLING_PARTNER]),
            is_staff=False,
            is_superuser=False,
        )
    if user.role == UserRole.EDUCATIONAL_INSTITUTION:
        return base.filter(
            Q(role=UserRole.RECYCLING_PARTNER)
            | Q(role=UserRole.PLATFORM_ADMIN)
            | Q(is_staff=True)
        )
    if user.role == UserRole.RECYCLING_PARTNER:
        return base.filter(
            Q(role=UserRole.EDUCATIONAL_INSTITUTION)
            | Q(role=UserRole.PLATFORM_ADMIN)
            | Q(is_staff=True)
        )
    return User.objects.none()


@login_required
@require_GET
def chat_workspace(request, thread_id=None):
    query = request.GET.get("q", "").strip()

    threads_qs = (
        ChatThread.objects.filter(
            Q(participant_low=request.user) | Q(participant_high=request.user)
        )
        .select_related("participant_low", "participant_high", "listing")
        .prefetch_related(
            Prefetch(
                "messages",
                queryset=ChatMessage.objects.select_related("sender").order_by("-created_at", "-id"),
                to_attr="ordered_messages_desc",
            )
        )
        .annotate(
            unread_count=Count(
                "messages",
                filter=Q(messages__is_read=False) & ~Q(messages__sender=request.user),
            )
        )
        .order_by("-updated_at")
    )

    thread_items = []
    existing_partner_ids = set()
    active_thread = None
    active_other_user = None
    active_messages = []

    for thread in threads_qs:
        other = thread.other_participant(request.user)
        if not can_users_chat(request.user, other):
            continue
        existing_partner_ids.add(other.pk)
        last_msg = thread.ordered_messages_desc[0] if thread.ordered_messages_desc else None
        other_name = _user_display_name(other)
        if query:
            matches_name = (
                query.lower() in other_name.lower()
                or query.lower() in other.email.lower()
                or (last_msg and query.lower() in last_msg.body.lower())
            )
            if not matches_name and (thread_id is None or thread.pk != thread_id):
                continue

        thread_items.append({
            "thread": thread,
            "other_user": other,
            "other_name": other_name,
            "role_badge": _user_role_badge(other),
            "last_message": last_msg,
            "unread_count": thread.unread_count,
        })

        if thread_id is not None and thread.pk == thread_id:
            active_thread = thread
            active_other_user = other

    if thread_id is not None and active_thread is None:
        thread_obj = get_object_or_404(ChatThread, pk=thread_id)
        if not thread_obj.has_participant(request.user) or not can_users_chat(
            request.user, thread_obj.other_participant(request.user)
        ):
            return HttpResponseForbidden("You do not have permission to access this conversation.")
        active_thread = thread_obj
        active_other_user = thread_obj.other_participant(request.user)

    if active_thread is not None:
        active_thread.messages.filter(is_read=False).exclude(sender=request.user).update(is_read=True)
        active_messages = list(
            active_thread.messages.select_related("sender").order_by("created_at", "id")
        )
        # Clear unread badge on the active item in the left list
        for item in thread_items:
            if item["thread"].pk == active_thread.pk:
                item["unread_count"] = 0

    contacts_qs = _eligible_contacts_queryset(request.user)
    if query:
        contacts_qs = contacts_qs.filter(
            Q(organization_name__icontains=query)
            | Q(contact_name__icontains=query)
            | Q(email__icontains=query)
        )

    contacts = []
    for contact in contacts_qs.order_by("organization_name", "email")[:40]:
        if contact.pk in existing_partner_ids:
            continue
        if not can_users_chat(request.user, contact):
            continue
        contacts.append({
            "user": contact,
            "display_name": _user_display_name(contact),
            "role_badge": _user_role_badge(contact),
        })

    context = {
        "query": query,
        "thread_items": thread_items,
        "contacts": contacts,
        "active_thread": active_thread,
        "active_other_user": active_other_user,
        "active_other_name": _user_display_name(active_other_user) if active_other_user else "",
        "active_other_badge": _user_role_badge(active_other_user) if active_other_user else "",
        "active_messages": active_messages,
    }
    return render(request, "chat/workspace.html", context)


@login_required
@require_POST
def chat_start(request, user_id):
    target_user = get_object_or_404(User, pk=user_id, is_active=True)
    if not can_users_chat(request.user, target_user):
        if _is_ajax(request):
            return JsonResponse({"error": "You are not permitted to chat with this account."}, status=403)
        return HttpResponseForbidden("You are not permitted to chat with this account.")

    listing = None
    listing_id = request.POST.get("listing_id") or request.GET.get("listing_id")
    if listing_id:
        listing = PaperListing.objects.filter(pk=listing_id).first()

    thread, _ = ChatThread.get_or_create_for_users(request.user, target_user, listing=listing)

    if _is_ajax(request):
        return JsonResponse({
            "thread_id": thread.pk,
            "redirect_url": f"/chat/{thread.pk}/",
        })
    return redirect("chat_thread", thread_id=thread.pk)


@login_required
@require_POST
def chat_send(request, thread_id):
    thread = get_object_or_404(
        ChatThread.objects.select_related("participant_low", "participant_high"),
        pk=thread_id,
    )
    if not thread.has_participant(request.user):
        if _is_ajax(request):
            return JsonResponse({"error": "Forbidden"}, status=403)
        return HttpResponseForbidden("You do not have permission to post in this conversation.")

    other_user = thread.other_participant(request.user)
    if not can_users_chat(request.user, other_user):
        if _is_ajax(request):
            return JsonResponse({"error": "Forbidden"}, status=403)
        return HttpResponseForbidden("You are not permitted to chat with this account.")

    body = ""
    if request.content_type == "application/json":
        try:
            payload = json.loads(request.body.decode("utf-8") or "{}")
            body = str(payload.get("body", "")).strip()
        except (ValueError, TypeError):
            body = ""
    else:
        body = request.POST.get("body", "").strip()

    if not body:
        if _is_ajax(request):
            return JsonResponse({"error": "Message cannot be empty."}, status=400)
        messages.error(request, "Please enter a message before sending.")
        return redirect("chat_thread", thread_id=thread.pk)

    msg = ChatMessage.objects.create(
        thread=thread,
        sender=request.user,
        body=body,
    )
    thread.updated_at = timezone.now()
    thread.save(update_fields=["updated_at"])

    if _is_ajax(request):
        return JsonResponse({
            "ok": True,
            "message": {
                "id": msg.pk,
                "body": msg.body,
                "sender_name": _user_display_name(request.user),
                "created_at": timezone.localtime(msg.created_at).strftime("%b %d, %H:%M"),
                "is_self": True,
            },
        })
    return redirect("chat_thread", thread_id=thread.pk)
