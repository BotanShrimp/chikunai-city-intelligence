"""Regional input contracts. Only repository-owned registration modules select code."""

import json
import re
from collections.abc import Callable
from dataclasses import dataclass
from importlib import import_module
from pathlib import Path

from pipelines.common.geography import GEOGRAPHIES, municipality_members
from pipelines.common.http import fetch_resource

ROOT = Path(__file__).resolve().parents[2]


@dataclass(frozen=True)
class Adapter:
    geography_id: str
    prefecture_id: str
    description: str
    builders: dict[str, Callable[..., list[dict]]]
    datasets: dict[str, tuple[str, str]]
    source_groups: dict[str, tuple[str, ...]]
    catalogs: tuple[str, ...]
    license_id: str

    def domains(self, domain):
        if not self.builders or domain != "all" and domain not in self.builders:
            raise ValueError(f"Unknown domain: {domain}")
        return tuple(self.builders) if domain == "all" else (domain,)

    def catalog(self, root=ROOT / "schemas/datasets", *, rows=GEOGRAPHIES, domain="all"):
        domains = self.domains(domain)
        city = municipality_members(self.geography_id, rows, prefecture_id=self.prefecture_id)[0]
        pref = next(r for r in rows if r["id"] == self.prefecture_id)
        directory = root / pref["slug"] / city["slug"]
        sources = {}
        source_domains = {}
        for group in self.catalogs:
            if not re.fullmatch(r"(?:(?:national|shared)/)?[a-z][a-z0-9_]*", group):
                raise ValueError(f"Invalid catalog ID: {group}")
            base = directory
            if group.startswith("national/"):
                base = root
            elif group.startswith("shared/"):
                base = directory.parent
            doc = json.loads((base / (group + ".json")).read_bytes())
            if doc["registry_group_id"] != Path(group).name or doc["domain"] not in self.builders:
                raise ValueError(f"Invalid catalog: {group}")
            for source in doc["datasets"]:
                key = source["dataset_id"]
                if key in sources:
                    raise ValueError(f"Duplicate source: {key}")
                sources[key] = source
                source_domains[key] = doc["domain"]
        for path, (suffix, _) in self.datasets.items():
            if path.split("/")[0] not in domains:
                continue
            name = city["slug"] + "_" + suffix
            for key in self.source_groups.get(name, (name,)):
                entry = sources.get(key)
                if (
                    not entry
                    or source_domains[key] != path.split("/")[0]
                    or entry["status"] != "verified"
                    or entry["license_id"] != self.license_id
                    or entry["redistribution_allowed"] is not True
                    or entry["transformation_allowed"] is not True
                ):
                    raise ValueError(f"Unapproved source: {key}")
        return sources


def registrations(prefecture):
    # Discover fixed registry modules, never module paths supplied by requests or JSON.
    for file in sorted((ROOT / "pipelines/sources").glob("*/registry.py")):
        name = file.parent.name
        if name != prefecture:
            continue
        module = import_module(f"pipelines.sources.{name}.registry")
        yield name, module.ADAPTERS


def resolve_adapter(geography_id, *, groups=None, rows=GEOGRAPHIES):
    registered = {}
    if groups is None:
        owner = municipality_members(geography_id, rows)[0]
        prefecture = next(row for row in rows if row["id"] == owner["parent_id"])
        groups = registrations(prefecture["slug"])
    for name, adapters in groups:
        for adapter in adapters:
            city = municipality_members(
                adapter.geography_id, rows, prefecture_id=adapter.prefecture_id
            )[0]
            pref = next(r for r in rows if r["id"] == adapter.prefecture_id)
            if (
                city["id"] != adapter.geography_id
                or pref["slug"] != name
                or city["id"] in registered
            ):
                raise ValueError(f"Invalid registration: {city['id']}")
            ids = {city["slug"] + "_" + suffix for suffix, _ in adapter.datasets.values()}
            if not adapter.datasets:
                raise ValueError(f"{city['id']}: empty datasets")
            if len(ids) != len(adapter.datasets):
                raise ValueError(f"{city['id']}: duplicate dataset IDs")
            if not adapter.source_groups.keys() <= ids:
                raise ValueError(f"{city['id']}: source_groups references unknown dataset")
            if not all(callable(builder) for builder in adapter.builders.values()):
                raise ValueError(f"{city['id']}: non-callable builder")
            if len(set(adapter.catalogs)) != len(adapter.catalogs):
                raise ValueError(f"{city['id']}: duplicate catalogs")
            if any(
                not keys or len(keys) != len(set(keys)) for keys in adapter.source_groups.values()
            ):
                raise ValueError(f"{city['id']}: empty or duplicate source_groups keys")
            if any(
                not re.fullmatch(r"[a-z][a-z0-9_]*/[a-z][a-z0-9_]*[.]json", p)
                for p in adapter.datasets
            ):
                raise ValueError(f"{city['id']}: invalid dataset path")
            if {p.split("/")[0] for p in adapter.datasets} != set(adapter.builders):
                raise ValueError(f"{city['id']}: dataset domains differ from builders")
            registered[city["id"]] = adapter
    if geography_id not in registered:
        raise ValueError(f"Unregistered geography: {geography_id}")
    return registered[geography_id]


class SourceBatch:
    """Share a verified original or its fetch failure within one update only."""

    def __init__(self, fetch=fetch_resource):
        self.fetch = fetch
        self.results = {}
        self.paths = {}

    def audit(self, url):
        resource = self.results.get(url)
        if resource is None or isinstance(resource, Exception):
            raise ValueError(f"Missing source: {url}")
        return resource.to_audit_dict()

    def __call__(self, url, path, *, refresh=False):
        if self.paths.setdefault(path, url) != url:
            raise ValueError("Cache path collision")
        if url not in self.results:
            try:
                self.results[url] = self.fetch(url, path, refresh=refresh)
            except Exception as error:
                self.results[url] = error
        result = self.results[url]
        if isinstance(result, Exception):
            raise result
        return result
