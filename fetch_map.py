"""Stage: get the map data. Download the OpenStreetMap regional extract from Geofabrik and
cut it down with osmium (pyosmium) to the box, into separate layers.

Data (c) OpenStreetMap contributors, ODbL 1.0.  Downloaded from Geofabrik.

Out: data/osm_layers.pkl  {layer: [(id, tags, coords_flat[lat,lon,...]), ...]}
     Relations (multipolygons) are stored as rings: coords = [ring0, ring1, ...] with a
     'member_roles' tag list so the processing stage knows outer from inner rings.
"""
import array
import json
import os
import pickle
import sys
import time
from bisect import bisect_left

import osmium

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402

MARGIN_DEG = 0.012  # ~1.3 km around the box, so ways that cross the box are caught

KEEP_KEYS_WAYS = {
    "building", "building:part", "highway", "railway", "landuse", "leisure", "natural",
    "waterway", "barrier", "man_made", "historic", "amenity", "tourism", "area", "place",
    "monument", "building:name",
}
KEEP_TAGS = {
    "building", "building:part", "building:height", "building:levels", "building:min_level",
    "building:min_height", "height", "roof:height", "roof:shape", "roof:colour", "roof:color",
    "building:colour", "building:color", "building:material", "name", "name:en", "alt_name",
    "official_name", "short_name", "wikidata", "wikipedia", "amenity", "historic", "tourism",
    "highway", "railway", "landuse", "leisure", "natural", "waterway", "barrier", "man_made",
    "place", "monument", "bridge", "tunnel", "layer", "oneway", "lanes", "motorroad",
    "construction", "service", "area", "width", "sidewalk", "surface", "level", "addr:street",
    "addr:housenumber", "operator", "religion", "denomination", "denote", "memorial", "castle_type",
    "protected_class", "golf", "water", "salt", "intermittent", "boundary", "ele", "location",
    "min_height", "type", "rooms", "start_date", "architect", "wikimedia_commons", "heritage",
    "height:roof", "roof:material", "roof:orientation", "cuisine", "office", "government",
    "public_transport", "station", "train", "ref", "int_ref", "nh", "old_ref", "network",
    "cycleway", "foot", "bicycle", "horse", "motor_vehicle", "vehicle", "access", "maxspeed",
    "is_in", "is_in:city", "is_in:state", "is_in:country", "addr:city", "addr:postcode",
    "description", "note", "fixme", "check_date", "wheelchair", "opening_hours", "phone",
    "website", "email", "wikipedia:en", "wikidata:architect", "heritage:operator",
    "heritage:since", "inscription", "architect:wikidata", "building:architecture",
    "architectural_style", "start_date:circa", "destroyed:reason", "destroyed",
    "temporary_name", "old_name", "official_name:en", "name:hi", "name:ur",
}


def has_keep_key(obj):
    for t in obj.tags:
        if t.k in KEEP_KEYS_WAYS:
            return True
    return False


def relevant_tags(obj):
    return {t.k: t.v for t in obj.tags if t.k in KEEP_TAGS}


def download():
    url = common.CONFIG["source_region"]["url"]
    dst = os.path.join(common.CACHE, "geofabrik", os.path.basename(url))
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    if os.path.exists(dst) and os.path.getsize(dst) > 100_000_000:
        return dst
    import subprocess
    tmp = dst + ".part"
    cmd = ["curl", "-sSL", "--fail", "-A", "central-delhi-blender-build/1.0", "-C", "-",
           "-o", tmp, url]
    print("downloading", url, flush=True)
    subprocess.run(cmd, check=True)
    os.replace(tmp, dst)
    print("saved", dst, os.path.getsize(dst), "bytes", flush=True)
    return dst


BITS = {"n": osmium.osm.NODE, "w": osmium.osm.WAY, "r": osmium.osm.RELATION}


def processor(path, kinds):
    fp = osmium.FileProcessor(path)
    fp.with_filter(osmium.filter.EntityFilter(BITS[kinds]))
    return fp


def main():
    path = download()
    b = common.CONFIG["bbox"]
    s, w, n, e = b["south"] - MARGIN_DEG, b["west"] - MARGIN_DEG, b["north"] + MARGIN_DEG, b["east"] + MARGIN_DEG
    t0 = time.time()

    # Pass 1: node ids and positions in the box + margin.
    ids, lats, lons = array.array("q"), array.array("f"), array.array("f")
    for node in processor(path, "n"):
        la, lo = node.lat, node.lon
        if s <= la <= n and w <= lo <= e:
            ids.append(node.id)
            lats.append(la)
            lons.append(lo)
    order = sorted(range(len(ids)), key=ids.__getitem__)
    ids = array.array("q", (ids[i] for i in order))
    lats = array.array("f", (lats[i] for i in order))
    lons = array.array("f", (lons[i] for i in order))
    print(f"pass1 nodes in box+margin: {len(ids)} in {time.time()-t0:.0f}s", flush=True)

    def locate(refs):
        """Return list of (lat, lon) or None where the node is outside the stored area."""
        out = []
        for r in refs:
            i = bisect_left(ids, r)
            out.append((lats[i], lons[i]) if i < len(ids) and ids[i] == r else None)
        return out

    def any_inside(refs):
        for r in refs:
            i = bisect_left(ids, r)
            if i < len(ids) and ids[i] == r:
                return True
        return False

    # Pass 1b: tagged nodes in the box (trees, towers, monuments, places).
    points = []
    fp = osmium.FileProcessor(path)
    fp.with_filter(osmium.filter.EntityFilter(osmium.osm.NODE))
    fp.with_filter(osmium.filter.KeyFilter("natural", "place", "historic", "monument", "tourism", "man_made", "amenity"))
    for node in fp:
        la, lo = node.lat, node.lon
        if b["south"] <= la <= b["north"] and b["west"] <= lo <= b["east"]:
            tags = {t.k: t.v for t in node.tags}
            if tags.get("natural") == "tree" or tags.get("place") or tags.get("historic") or tags.get("monument") \
                    or tags.get("tourism") == "attraction" or tags.get("man_made") in ("tower", "minaret", "mast", "lighthouse") \
                    or tags.get("amenity") in ("place_of_worship", "theatre", "arts_centre"):
                points.append((node.id, relevant_tags(node), la, lo))
    print(f"pass1b tagged nodes in box: {len(points)} in {time.time()-t0:.0f}s", flush=True)

    # Pass 2: tagged ways touching the box.
    ways = []  # (id, tags, flat coords lat,lon,..)
    kept_way_ids = set()
    for way in processor(path, "w"):
        if not has_keep_key(way):
            continue
        refs = [nr.ref for nr in way.nodes]
        if not any_inside(refs):
            continue
        locs = locate(refs)
        flat = array.array("f")
        for p in locs:
            if p is not None:
                flat.extend(p)
        if len(flat) >= 4:
            ways.append((way.id, relevant_tags(way), flat))
            kept_way_ids.add(way.id)
    print(f"pass2 ways kept: {len(ways)} in {time.time()-t0:.0f}s", flush=True)

    # Pass 3: relations with relevant tags that use kept ways or in-box nodes.
    relations = []
    missing = set()
    for rel in processor(path, "r"):
        tags = {t.k: t.v for t in rel.tags}
        if not any(k in KEEP_KEYS_WAYS for k in tags):
            continue
        mem_ways = [m.ref for m in rel.members if m.type == "w"]
        mem_nodes = [m.ref for m in rel.members if m.type == "n"]
        if not (any(w in kept_way_ids for w in mem_ways) or any_inside(mem_nodes)):
            continue
        relations.append((rel.id, relevant_tags(rel), [(m.type, m.ref, m.role) for m in rel.members]))
        missing.update(w for w in mem_ways if w not in kept_way_ids)
    print(f"pass3 relations kept: {len(relations)}, missing member ways: {len(missing)} in {time.time()-t0:.0f}s", flush=True)

    # Pass 4-6: geometry for member ways of relations that cross the box without a node inside it.
    if missing:
        need_nodes = set()
        for way in processor(path, "w"):
            if way.id in missing:
                need_nodes.update(nr.ref for nr in way.nodes)
        need_nodes = {r for r in need_nodes if not any_inside([r])}
        extra_lat, extra_lon = {}, {}
        if need_nodes:
            for node in processor(path, "n"):
                if node.id in need_nodes:
                    extra_lat[node.id] = node.lat
                    extra_lon[node.id] = node.lon
        for way in processor(path, "w"):
            if way.id in missing:
                flat = array.array("f")
                for nr in way.nodes:
                    la, lo = None, None
                    i = bisect_left(ids, nr.ref)
                    if i < len(ids) and ids[i] == nr.ref:
                        la, lo = lats[i], lons[i]
                    elif nr.ref in extra_lat:
                        la, lo = extra_lat[nr.ref], extra_lon[nr.ref]
                    if la is not None:
                        flat.extend((la, lo))
                if len(flat) >= 4:
                    ways.append((way.id, relevant_tags(way), flat))
                    kept_way_ids.add(way.id)
        print(f"pass4-6 extra member ways added in {time.time()-t0:.0f}s", flush=True)

    way_index = {w[0]: w for w in ways}

    # Split into layers. Relations become ring lists.
    layers = {"buildings": [], "roads": [], "railways": [], "water": [], "parks": [], "landuse": [],
              "barriers": [], "points_of_interest": [], "other": []}

    def layer_for(tags):
        if "building" in tags or "building:part" in tags:
            return "buildings"
        if "highway" in tags:
            return "roads"
        if "railway" in tags:
            return "railways"
        if tags.get("natural") in ("water", "waterway", "bay", "strait", "wetland") or tags.get("waterway") in ("riverbank", "dock") or tags.get("landuse") in ("reservoir", "basin"):
            return "water"
        if tags.get("leisure") in ("park", "garden", "golf_course", "nature_reserve", "recreation_ground", "pitch", "playground", "stadium") or tags.get("landuse") in ("grass", "forest", "meadow", "village_green", "recreation_ground", "cemetery") or tags.get("natural") in ("wood", "scrub", "heath", "grassland"):
            return "parks"
        if "landuse" in tags:
            return "landuse"
        if "barrier" in tags:
            return "barriers"
        return "other"

    for wid, tags, flat in ways:
        layer = layer_for(tags)
        if layer == "other" and not (tags.get("man_made") == "tower" or tags.get("historic") or tags.get("tourism") or tags.get("monument") or tags.get("amenity")):
            continue
        if layer == "other" and tags.get("waterway") and tags.get("waterway") != "riverbank":
            layer = "water"
            if tags.get("waterway") not in ("river", "stream", "canal", "drain"):
                continue
        layers[layer].append((f"w{wid}", tags, [flat]))

    n_rel = 0
    for rid, tags, members in relations:
        layer = layer_for(tags)
        if layer == "other":
            continue
        rings, roles = [], []
        for mtype, ref, role in members:
            if mtype != "w" or ref not in way_index:
                continue
            rings.append(way_index[ref][2])
            roles.append(role)
        if not rings:
            continue
        n_rel += 1
        layers[layer].append((f"r{rid}", dict(tags, _roles=roles), rings))

    with open(os.path.join(common.DATA, "osm_layers.pkl"), "wb") as f:
        pickle.dump({"meta": {"source": common.CONFIG["source_region"]["url"], "margin_deg": MARGIN_DEG},
                     "layers": layers, "points": points}, f, protocol=pickle.HIGHEST_PROTOCOL)
    summary = {k: len(v) for k, v in layers.items()}
    print("layers:", summary, "relations as rings:", n_rel, f"total {time.time()-t0:.0f}s")


if __name__ == "__main__":
    main()
