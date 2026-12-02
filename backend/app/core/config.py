"""Uygulama ayarları — ortam değişkenlerinden okunur, açılışta doğrulanır."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, PostgresDsn, computed_field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    environment: Literal["development", "test", "production"] = Field("development", alias="APP_ENV")
    host: str = "127.0.0.1"
    port: int = Field(8000, ge=1, le=65535)
    log_level: Literal["critical", "error", "warning", "info", "debug"] = "info"

    database_url: PostgresDsn = Field(alias="DATABASE_URL")
    db_pool_size: int = 10
    db_echo: bool = False

    jwt_secret: str = Field(min_length=32, alias="JWT_SECRET")
    jwt_access_ttl_minutes: int = 15
    jwt_refresh_ttl_days: int = 14
    cors_origins: str = "http://localhost:5173"

    upload_dir: str = "./storage/uploads"
    max_upload_mb: float = 8
    max_photos_per_request: int = 5

    # Pilot kentin hizmet alanı (Erzurum merkez ilçeleri)
    city_name: str = "Erzurum"
    city_bbox_min_lat: float = 39.78
    city_bbox_max_lat: float = 40.02
    city_bbox_min_lng: float = 41.05
    city_bbox_max_lng: float = 41.45

    # Tekilleştirme ve tekrar
    default_dedup_radius_m: int = 50
    recurrence_window_days: int = 90
    max_location_accuracy_m: float = 100
    critical_facility_radius_m: float = 150
    reports_per_user_per_hour: int = 10
    auto_verify_email: bool = False

    # Saha yönlendirme
    field_location_ttl_min: int = 45
    nearby_dispatch_radius_km: float = 3
    dispatch_road_factor: float = 1.35
    dispatch_avg_speed_kmh: float = 25

    # Otomasyon ve cihazlar
    system_user_email: str = "otomasyon@kentgoz.local"
    auto_dispatch_full_containers: bool = True
    predictive_dispatch_hours: float = 3
    drone_auto_confirm_confidence: float = Field(0.92, ge=0.5, le=1)
    sensor_offline_hours: float = 6
    drone_telemetry_stale_minutes: float = 10

    # MQTT köprüsü (sensör ağ geçitleri ve drone istasyonları)
    mqtt_enabled: bool = False
    mqtt_host: str = "localhost"
    mqtt_port: int = 1883
    mqtt_username: str | None = None
    mqtt_password: str | None = None
    mqtt_tls: bool = False
    mqtt_topic_prefix: str = "kentgoz/v1"
    mqtt_client_id: str = "kentgoz-api"

    @computed_field  # type: ignore[prop-decorator]
    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def async_database_url(self) -> str:
        url = str(self.database_url)
        return url.replace("postgresql://", "postgresql+asyncpg://", 1)

    @property
    def is_production(self) -> bool:
        return self.environment == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()
