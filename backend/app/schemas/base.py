"""API şemalarının tabanı: JSON alanları camelCase, Python tarafı snake_case."""

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True, serialize_by_alias=True)


class Envelope[T](CamelModel):
    success: bool = True
    data: T


def ok[T](data: T) -> Envelope[T]:
    return Envelope[T](data=data)
