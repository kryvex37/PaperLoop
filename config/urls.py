from django.contrib import admin
from django.urls import include, path

from accounts import chat_views
from accounts import marketplace_views
from accounts import views as account_views


handler403 = "accounts.views.permission_denied"

urlpatterns = [
    path("admin/", admin.site.urls),
    path("accounts/", include("accounts.urls")),
    path("marketplace/", marketplace_views.marketplace_feed, name="marketplace_feed"),
    path("marketplace/<int:pk>/", marketplace_views.marketplace_detail, name="marketplace_detail"),
    path("marketplace/<int:pk>/photo/", marketplace_views.marketplace_listing_photo, name="marketplace_listing_photo"),
    path("marketplace/<int:pk>/request-pickup/", marketplace_views.marketplace_request_pickup, name="marketplace_request_pickup"),
    path("chat/", chat_views.chat_workspace, name="chat_workspace"),
    path("chat/<int:thread_id>/", chat_views.chat_workspace, name="chat_thread"),
    path("chat/start/<int:user_id>/", chat_views.chat_start, name="chat_start"),
    path("chat/<int:thread_id>/send/", chat_views.chat_send, name="chat_send"),
    path("", account_views.dashboard, name="home"),
]
