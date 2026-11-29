import time
filename = input("nume fisier .mss >> ")
data = open(filename,"rb").read()
decoded = bytes((b - 0x99) % 256 for b in data)
print(decoded)
time.sleep(645646456)