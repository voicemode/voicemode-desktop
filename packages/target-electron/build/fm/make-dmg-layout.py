# /// script
# dependencies = ["ds-store==1.3.1"]
# ///
"""The disk image's window: VoiceMode on the left, Applications on the right.
Without it Finder goes by the alphabet, and the drag runs backwards.

    uv run make-dmg-layout.py     writes dmg.DS_Store, which mac-release.sh puts in the image
"""
import pathlib

from ds_store import DSStore

out = pathlib.Path(__file__).with_name("dmg.DS_Store")
out.unlink(missing_ok=True)
with DSStore.open(str(out), "w+") as d:
    d["."]["vSrn"] = ("long", 1)
    d["."]["bwsp"] = {
        "WindowBounds": "{{220, 260}, {540, 340}}",
        "ShowSidebar": False, "ShowToolbar": False, "ShowStatusBar": False,
        "ShowPathbar": False, "ShowTabView": False, "ContainerShowSidebar": False,
    }
    d["."]["icvp"] = {
        "viewOptionsVersion": 1, "arrangeBy": "none", "iconSize": 112.0, "textSize": 13.0,
        "gridSpacing": 100.0, "gridOffsetX": 0.0, "gridOffsetY": 0.0, "labelOnBottom": True,
        "showIconPreview": True, "showItemInfo": False, "backgroundType": 0,
        "backgroundColorRed": 1.0, "backgroundColorGreen": 1.0, "backgroundColorBlue": 1.0,
    }
    d["VoiceMode.app"]["Iloc"] = (140, 150)
    d["Applications"]["Iloc"] = (400, 150)
