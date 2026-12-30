import json
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field, field_validator

# Payload caps (Phase 0 H4) — bound untrusted input so a single request can't
# exhaust memory/DB. A prompt is a short brief; a serialized layout of hundreds
# of rooms is still well under this.
MAX_PROMPT_LENGTH = 2000
MAX_LAYOUT_JSON_BYTES = 2_000_000


def _validate_layout_size(value: dict[str, Any]) -> dict[str, Any]:
    if len(json.dumps(value).encode("utf-8")) > MAX_LAYOUT_JSON_BYTES:
        raise ValueError("Layout payload is too large")
    return value


class SaveDesignRequest(BaseModel):
    layout: dict[str, Any]
    version_name: str | None = Field(default=None, alias="versionName")
    change_summary: str | None = Field(default=None, alias="changeSummary")
    thumbnail_url: str | None = Field(default=None, alias="thumbnailUrl")
    # The revision this layout was edited from. Refused with 409 when the design
    # has moved on since (another tab or collaborator saved). Omitted = overwrite.
    base_revision: int | None = Field(default=None, alias="baseRevision", ge=0)

    model_config = {"populate_by_name": True}

    _check_layout_size = field_validator("layout")(_validate_layout_size)


class DesignDraftSaveRequest(BaseModel):
    layout: dict[str, Any]
    base_revision: int | None = Field(default=None, alias="baseRevision", ge=0)

    model_config = {"populate_by_name": True}

    _check_layout_size = field_validator("layout")(_validate_layout_size)


class RoomPosition(BaseModel):
    x: float
    y: float
    z: float


class RoomSize(BaseModel):
    w: float
    h: float
    d: float


class RoomRotation(BaseModel):
    x: float
    y: float
    z: float


class RoomResponse(BaseModel):
    # Everything the editor saved on an object comes back: dropping unlisted
    # keys turned custom room shapes into boxes on every reload, and lost which
    # walls, windows and furniture were placed automatically.
    model_config = {"extra": "allow"}

    id: str
    label: str
    roomType: str | None = None
    objectType: str | None = None
    floorId: str | None = None
    floorLevel: int | None = None
    zone: str | None = None
    hostWallId: str | None = None
    position: RoomPosition
    size: RoomSize
    rotation: RoomRotation | None = None
    color: str


class GenerateMetadata(BaseModel):
    # Keep keys this model does not list (saved views, site, masses, the
    # user's wall/door choices...): dropping them here lost them on every
    # load from a saved design, share link or restored version.
    model_config = {"extra": "allow"}

    pipeline: str | None = None
    prompt: str | None = None
    building_type: str | None = None
    buildingType: str | None = None
    style: str | None = None
    room_count: int | None = None
    totalFloors: int | None = None
    totalRooms: int | None = None
    totalObjects: int | None = None
    totalAreaSqm: float | None = None
    requestedAreaSqm: float | None = None
    patternDataUsed: bool | None = None
    patternDataSource: str | None = None
    zonesDetected: list[str] | None = None
    template: str | None = None
    templateStrategy: str | None = None
    designParams: dict[str, Any] | None = None
    placementEngine: str | None = None
    candidateCount: int | None = None
    graphSatisfaction: dict[str, Any] | None = None
    orientation: dict[str, Any] | None = None
    programConstraints: dict[str, Any] | None = None
    program: dict[str, Any] | None = None
    programValidation: dict[str, Any] | None = None
    mvpRequirements: dict[str, Any] | None = None
    mvpQuality: dict[str, Any] | None = None
    mvpVastuEnabled: bool | None = None


class BuildingResponse(BaseModel):
    floorHeight: float


class FloorFootprint(BaseModel):
    x: float
    z: float
    w: float
    d: float


class FloorResponse(BaseModel):
    id: str
    name: str
    level: int
    elevation: float
    footprint: FloorFootprint | None = None
    rooms: list[RoomResponse]


class GenerationInsights(BaseModel):
    score: int
    reasons: list[str]
    warnings: list[str]
    appliedRules: list[str]


class GenerateResponse(BaseModel):
    version: str
    designId: str | None = None
    designVersionId: str | None = None
    metadata: GenerateMetadata
    building: BuildingResponse | None = None
    floors: list[FloorResponse] | None = None
    rooms: list[RoomResponse]
    insights: GenerationInsights | None = None


class RevisionedResponse(GenerateResponse):
    """What the editor loads and saves: the layout plus the design's revision
    when it was read. Send it back as `baseRevision`."""

    revision: int | None = None


class DesignDraftResponse(RevisionedResponse):
    id: str
    projectId: str
    versionNumber: int
    versionType: str
    changeSummary: str | None = None
    createdAt: datetime
    metadata: dict[str, Any]
