"""Alan değer kümeleri. Değer adları API sözleşmesinin parçasıdır; değiştirmeyin."""

from enum import StrEnum


class UserRole(StrEnum):
    CITIZEN = "CITIZEN"
    OPERATOR = "OPERATOR"
    FIELD_AGENT = "FIELD_AGENT"
    DEPT_MANAGER = "DEPT_MANAGER"
    ANALYST = "ANALYST"
    ADMIN = "ADMIN"


STAFF_ROLES = frozenset({UserRole.OPERATOR, UserRole.FIELD_AGENT, UserRole.DEPT_MANAGER, UserRole.ANALYST, UserRole.ADMIN})
DISPATCHER_ROLES = frozenset({UserRole.OPERATOR, UserRole.DEPT_MANAGER, UserRole.ADMIN})


class CategoryGroup(StrEnum):
    INFRASTRUCTURE = "INFRASTRUCTURE"
    WASTE = "WASTE"
    ROAD = "ROAD"
    LIGHTING = "LIGHTING"
    PARKS = "PARKS"
    WEATHER = "WEATHER"
    OTHER = "OTHER"


class IssueStatus(StrEnum):
    NEW = "NEW"
    VERIFIED = "VERIFIED"
    ASSIGNED = "ASSIGNED"
    IN_PROGRESS = "IN_PROGRESS"
    ON_HOLD = "ON_HOLD"
    RESOLVED = "RESOLVED"
    CLOSED = "CLOSED"
    REJECTED = "REJECTED"
    DUPLICATE = "DUPLICATE"
    REOPENED = "REOPENED"


OPEN_STATUSES = frozenset({IssueStatus.NEW, IssueStatus.VERIFIED, IssueStatus.ASSIGNED, IssueStatus.IN_PROGRESS, IssueStatus.ON_HOLD, IssueStatus.REOPENED})


class Priority(StrEnum):
    P1 = "P1"
    P2 = "P2"
    P3 = "P3"
    P4 = "P4"


class LocationSource(StrEnum):
    GPS = "GPS"
    MAP_PICK = "MAP_PICK"
    ADDRESS = "ADDRESS"


class ReportChannel(StrEnum):
    WEB = "WEB"
    PWA = "PWA"
    OPERATOR_PHONE = "OPERATOR_PHONE"
    CAMERA = "CAMERA"
    STAFF_OBSERVATION = "STAFF_OBSERVATION"
    IOT_SENSOR = "IOT_SENSOR"
    DRONE = "DRONE"


class MobilityImpact(StrEnum):
    SLOWED = "SLOWED"
    PEDESTRIAN_DIFFICULT = "PEDESTRIAN_DIFFICULT"
    VEHICLE_DIFFICULT = "VEHICLE_DIFFICULT"
    BLOCKED = "BLOCKED"


class ResolutionAction(StrEnum):
    SNOW_PLOWING = "SNOW_PLOWING"
    SALTING = "SALTING"
    GRITTING = "GRITTING"
    SNOW_HAULING = "SNOW_HAULING"
    ICICLE_REMOVAL = "ICICLE_REMOVAL"
    ROOF_SNOW_REMOVAL = "ROOF_SNOW_REMOVAL"
    SAFETY_CORDON = "SAFETY_CORDON"
    DRAIN_CLEARING = "DRAIN_CLEARING"


class CameraStreamType(StrEnum):
    HLS = "HLS"
    MJPEG = "MJPEG"
    SNAPSHOT = "SNAPSHOT"
    SIMULATED = "SIMULATED"


class CameraStatus(StrEnum):
    ONLINE = "ONLINE"
    OFFLINE = "OFFLINE"
    MAINTENANCE = "MAINTENANCE"


class CameraCondition(StrEnum):
    CLEAR = "CLEAR"
    SNOW_LIGHT = "SNOW_LIGHT"
    SNOW_HEAVY = "SNOW_HEAVY"
    ICE = "ICE"
    ROOF_ICE = "ROOF_ICE"
    FLOOD = "FLOOD"
    TRAFFIC_JAM = "TRAFFIC_JAM"
    ACCIDENT = "ACCIDENT"
    OTHER = "OTHER"


class AttachmentKind(StrEnum):
    REPORT = "REPORT"
    BEFORE = "BEFORE"
    AFTER = "AFTER"
    INTERNAL = "INTERNAL"


class NotificationType(StrEnum):
    ISSUE_CREATED = "ISSUE_CREATED"
    ISSUE_MERGED = "ISSUE_MERGED"
    ISSUE_STATUS_CHANGED = "ISSUE_STATUS_CHANGED"
    ISSUE_ASSIGNED = "ISSUE_ASSIGNED"
    ISSUE_RESOLVED = "ISSUE_RESOLVED"
    SLA_BREACHED = "SLA_BREACHED"
    WEATHER_ALERT = "WEATHER_ALERT"
    NEARBY_ISSUE = "NEARBY_ISSUE"
    DEVICE_ALERT = "DEVICE_ALERT"


class TeamDutyStatus(StrEnum):
    OFF_DUTY = "OFF_DUTY"
    AVAILABLE = "AVAILABLE"
    ON_TASK = "ON_TASK"


class FacilityType(StrEnum):
    SCHOOL = "SCHOOL"
    HOSPITAL = "HOSPITAL"
    ELDERLY_CARE = "ELDERLY_CARE"
    TRANSPORT_HUB = "TRANSPORT_HUB"


class WeatherAlertType(StrEnum):
    HEAVY_RAIN = "HEAVY_RAIN"
    STORM = "STORM"
    FROST = "FROST"
    SNOW = "SNOW"
    HEAT = "HEAT"


class AlertSeverity(StrEnum):
    YELLOW = "YELLOW"
    ORANGE = "ORANGE"
    RED = "RED"


class HotspotStatus(StrEnum):
    ACTIVE = "ACTIVE"
    UNDER_REVIEW = "UNDER_REVIEW"
    PERMANENT_FIX_PLANNED = "PERMANENT_FIX_PLANNED"
    RESOLVED_PERMANENTLY = "RESOLVED_PERMANENTLY"


class ContainerType(StrEnum):
    DOMESTIC = "DOMESTIC"
    RECYCLING = "RECYCLING"
    GLASS = "GLASS"
    UNDERGROUND = "UNDERGROUND"


class ReadingSource(StrEnum):
    SENSOR = "SENSOR"
    MANUAL = "MANUAL"
    DRONE = "DRONE"


class DroneStatus(StrEnum):
    IDLE = "IDLE"
    IN_FLIGHT = "IN_FLIGHT"
    CHARGING = "CHARGING"
    MAINTENANCE = "MAINTENANCE"
    OFFLINE = "OFFLINE"


class MissionStatus(StrEnum):
    PLANNED = "PLANNED"
    IN_PROGRESS = "IN_PROGRESS"
    COMPLETED = "COMPLETED"
    ABORTED = "ABORTED"


class MissionPurpose(StrEnum):
    WINTER_SURVEY = "WINTER_SURVEY"
    WASTE_SURVEY = "WASTE_SURVEY"
    TRAFFIC = "TRAFFIC"
    FLOOD = "FLOOD"
    GENERAL = "GENERAL"


class DetectionType(StrEnum):
    SNOW_ACCUMULATION = "SNOW_ACCUMULATION"
    ROAD_BLOCKED_SNOW = "ROAD_BLOCKED_SNOW"
    ICE = "ICE"
    ROOF_ICE = "ROOF_ICE"
    LITTERING = "LITTERING"
    ILLEGAL_DUMPING = "ILLEGAL_DUMPING"
    CONTAINER_OVERFLOW = "CONTAINER_OVERFLOW"
    FLOOD = "FLOOD"
    ROAD_DAMAGE = "ROAD_DAMAGE"
    FALLEN_TREE = "FALLEN_TREE"
    TRAFFIC_CONGESTION = "TRAFFIC_CONGESTION"


class DetectionStatus(StrEnum):
    PENDING_REVIEW = "PENDING_REVIEW"
    CONFIRMED = "CONFIRMED"
    DISMISSED = "DISMISSED"


class DeviceKind(StrEnum):
    """Sisteme veri gönderen donanım türleri"""

    SENSOR_GATEWAY = "SENSOR_GATEWAY"  # LoRaWAN / NB-IoT ağ geçidi: birden çok konteyner sensörü
    DRONE_STATION = "DRONE_STATION"  # drone yer istasyonu + görüntü analizi hattı
    CAMERA_ANALYTICS = "CAMERA_ANALYTICS"  # kamera görüntü analizi sunucusu


class DeviceStatus(StrEnum):
    ACTIVE = "ACTIVE"
    DISABLED = "DISABLED"
    REVOKED = "REVOKED"
