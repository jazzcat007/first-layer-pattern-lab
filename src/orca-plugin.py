# /// script
# [tool.orcaslicer.plugin]
# name = "First Layer Pattern Lab"
# description = "Offline inlay patterns, first-layer speeds and skirt settings for saved OrcaSlicer projects."
# version = "1.1.0"
# ///

import base64
import binascii
import re
import zlib
from pathlib import Path

import orca


PAGE = (
    # BUNDLED_PAGE
)
MESSAGE = "pattern-lab-save"
MAX_BYTES = 96 * 1024 * 1024
CHUNK_BYTES = 48 * 1024


class PatternLabPage(orca.pages.PagesPluginCapabilityBase):
    transfer = None

    def get_name(self):
        return "First Layer Lab"

    def get_ui(self):
        self.transfer = None
        return zlib.decompress(base64.b64decode(PAGE)).decode("utf-8")

    def on_message(self, message):
        if not isinstance(message, dict) or message.get("type") != MESSAGE:
            return
        token = message.get("id")
        if not isinstance(token, str) or not re.fullmatch(r"[0-9-]{1,48}", token):
            return
        response = {"type": MESSAGE, "id": token}
        try:
            self.receive(token, message)
        except (ValueError, binascii.Error) as error:
            self.transfer = None
            response["error"] = str(error)
        except (OSError, RuntimeError):
            self.transfer = None
            response["error"] = "Could not save to Downloads. Check OrcaSlicer's file permissions and free space."
        self.post_message(response)

    def receive(self, token, message):
        action = message.get("action")
        if action == "begin":
            name, size = message.get("name"), message.get("size")
            if (
                not isinstance(name, str)
                or not re.fullmatch(r'[^.][^/\\:\x00-\x1f]*\.(3mf|svg|stl)', name)
                or len(name.encode("utf-8")) > 230
            ):
                raise ValueError("The export needs a valid .3mf, .svg or .stl filename.")
            if type(size) is not int or not 0 < size <= MAX_BYTES:
                raise ValueError("This export exceeds OrcaSlicer's 96 MB transfer limit.")
            self.transfer = (token, name, size, bytearray())
            return

        if self.transfer is None or token != self.transfer[0]:
            raise ValueError("The export was interrupted. Try downloading it again.")
        _, name, size, contents = self.transfer
        if action == "append":
            data = message.get("data")
            offset = message.get("offset")
            if type(offset) is not int or offset != len(contents):
                raise ValueError("The export arrived out of order. Try downloading it again.")
            if not isinstance(data, str) or len(data) > CHUNK_BYTES * 4 // 3:
                raise ValueError("The export contains an invalid data chunk.")
            chunk = base64.b64decode(data, validate=True)
            if len(chunk) != min(CHUNK_BYTES, size - len(contents)):
                raise ValueError("The export data does not match the expected file size.")
            contents.extend(chunk)
        elif action == "finish" and len(contents) == size:
            self.transfer = None
            self.save(name, contents)
        else:
            raise ValueError("The export is incomplete. Try downloading it again.")

    def save(self, name, contents):
        folder = Path.home() / "Downloads"
        file = Path(name)
        for index in range(1, 1001):
            destination = folder / (name if index == 1 else f"{file.stem}-{index}{file.suffix}")
            try:
                handle = destination.open("xb")
            except FileExistsError:
                continue
            try:
                with handle:
                    handle.write(contents)
            except OSError:
                destination.unlink(missing_ok=True)
                raise
            return
        raise OSError("No available export filename")


@orca.plugin
class PatternLabPlugin(orca.base):
    def register_capabilities(self):
        orca.register_capability(PatternLabPage)
