"""Verify the Android identities that must survive a Gradle rebuild and an in-place update."""
from pathlib import Path
import re
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile


ANDROID = '{http://schemas.android.com/apk/res/android}'
FIELDS = ('name', 'exported', 'permission', 'enabled', 'targetActivity', 'taskAffinity',
          'allowBackup', 'usesCleartextTraffic', 'versionCode', 'versionName')
TAGS = {'manifest', 'application', 'activity', 'activity-alias', 'service', 'provider',
        'receiver', 'uses-permission', 'uses-permission-sdk-23'}


def attributes(tree):
    """Read each element with its own immediate attributes from aapt2 dump xmltree."""
    for tag, block in re.findall(r'E: ([\w-]+)[^\n]*((?:\n\s*A:[^\n]*)*)', tree):
        attrs = re.findall(r'android:(\w+)\([^)]*\)=("[^"]*"|[^\s]+)', block)
        yield tag, {key: value.strip('"') for key, value in attrs}


def classes(apk, tool):
    # dexdump on Windows needs an extracted DEX, even for an uncompressed ZIP entry.
    with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile(apk) as archive:
        for name in archive.namelist():
            if re.fullmatch(r'classes\d*\.dex', name):
                dex = Path(tmp) / name
                dex.write_bytes(archive.read(name))
                listing = subprocess.check_output([tool('dexdump'), dex])
                for path in re.findall(rb"Class descriptor\s*:\s*'L([^']+);'", listing):
                    yield path.decode('utf8', errors='replace').replace('/', '.')


def verify(apk, inputs, package, tool):
    def dump(*args):
        return subprocess.check_output([tool('aapt2'), 'dump', *args], encoding='utf8')

    def identity(tag, attrs):
        values = [tag]
        for field in FIELDS:
            value = attrs.get(field, '')
            if field in ('name', 'targetActivity') and value.startswith('.'):
                value = package + value
            values.append(value)
        return tuple(values)

    manifest = ET.parse(inputs / 'AndroidManifest.xml')
    expected = [identity(node.tag, {key.removeprefix(ANDROID): v for key, v in node.attrib.items()})
                for node in manifest.iter() if node.tag in TAGS]
    tree = dump('xmltree', apk, '--file', 'AndroidManifest.xml')
    actual = [identity(tag, attrs) for tag, attrs in attributes(tree) if tag in TAGS]
    if sorted(actual) != sorted(expected):
        raise ValueError('Packaged permissions, version or Android components changed')
    sdk, = (attrs for tag, attrs in attributes(tree) if tag == 'uses-sdk')
    if sdk.get('minSdkVersion') != '29' or sdk.get('targetSdkVersion') != '35':
        raise ValueError('Unexpected packaged Android SDK levels')
    required = {name for tag, name, *_ in actual
                if name and tag in ('application', 'activity', 'service', 'provider', 'receiver')}
    if required - set(classes(apk, tool)):
        raise ValueError('Android component missing from DEX')

    # AGP shortens resource paths, so look up the compiled XML by its resource name.
    resources = dump('resources', apk)
    path, = re.findall(r'\bxml/shortcuts\s+\(\)\s+\(file\)\s+(\S+\.xml)', resources)
    shortcuts = dump('xmltree', apk, '--file', path)
    intents = [(attrs.get('targetPackage'), attrs.get('targetClass'), attrs.get('action'))
               for tag, attrs in attributes(shortcuts) if tag == 'intent']
    if sorted(intents) != [(package, package + '.TimePunch', package + action)
                           for action in ('.CLOCK_IN', '.CLOCK_OUT')]:
        raise ValueError('Unexpected punch shortcut targets')
