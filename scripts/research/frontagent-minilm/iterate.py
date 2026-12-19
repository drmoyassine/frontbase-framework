"""Follow up the late-layer gain and final LayerNorm effects on development only."""

from edit import first, bank, evaluate, sys

second = dict(
    combined=dict(norm=1, attention=0.45, start=3),
    modest=dict(norm=1, attention=0.2, start=3),
    last=dict(norm=1, attention=0.45, start=5),
    stronger=dict(norm=1, attention=0.7, start=3),
    facts=dict(norm=1, attention=0.35, start=3, mode="missing"),
)
variants = {**first, **second}
if __name__ == "__main__":
    for tag in sys.argv[1:] or list(second):
        evaluate(tag, variants[tag], bank("challenge"))
