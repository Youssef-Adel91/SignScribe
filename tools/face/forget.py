"""Delete all enrolled IDs and face vectors from the local SignScribe gallery."""

from argparse import ArgumentParser

from profiles import Profiles


def forget():
    if input("Type FORGET to delete every local profile: ") == "FORGET":
        Profiles().forget()
        print("No profiles remain.")
    else:
        print("Cancelled.")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument(
        "--forget", action="store_true", help="Confirm deletion at the prompt."
    )
    parser.parse_args()
    forget()
