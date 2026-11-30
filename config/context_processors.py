from django.conf import settings


def google_maps_api_key(request):
    """Expose the browser-restricted Maps key only to templates that need it."""
    return {"GOOGLE_MAPS_API_KEY": settings.GOOGLE_MAPS_API_KEY}
