from PIL import Image, ImageDraw, ImageFont
import sys
S=1024
BG=(14,18,22); CARD=(29,36,42); AMBER=(233,169,74); TEXT=(230,235,239)
def tile(size, pad=0, word=True):
    im=Image.new('RGBA',(S,S),(0,0,0,0)); d=ImageDraw.Draw(im)
    r=int(S*0.22)
    d.rounded_rectangle([pad,pad,S-1-pad,S-1-pad], radius=r, fill=BG)
    inner=S-2*pad; ox=pad; sc=inner/S
    def P(x,y): return (ox+x*sc, ox+y*sc)
    def W(v): return max(1,int(v*sc))
    cy = 400 if word else 470
    # envelope
    ex0,ey0,ex1,ey1 = 230, cy-150, 700, cy+170
    d.rounded_rectangle([*P(ex0,ey0),*P(ex1,ey1)], radius=W(40), outline=AMBER, width=W(38))
    d.line([P(ex0+20,ey0+30),P((ex0+ex1)/2,cy+30),P(ex1-20,ey0+30)], fill=AMBER, width=W(38), joint='curve')
    # calendar tile overlapping bottom right
    cx0,cy0,cx1,cy1 = 560, cy+10, 800, cy+250
    d.rounded_rectangle([*P(cx0-22,cy0-22),*P(cx1+22,cy1+22)], radius=W(52), fill=BG)
    d.rounded_rectangle([*P(cx0,cy0),*P(cx1,cy1)], radius=W(36), fill=CARD, outline=TEXT, width=W(20))
    d.rectangle([*P(cx0+10,cy0+10),*P(cx1-10,cy0+62)], fill=TEXT)
    for x in (cx0+65, cx1-65):
        d.line([P(x,cy0-28),P(x,cy0+30)], fill=TEXT, width=W(22))
    # check mark
    d.line([P(cx0+55,cy0+150),P(cx0+105,cy0+200),P(cx1-45,cy0+100)], fill=AMBER, width=W(30), joint='curve')
    if word:
        f=ImageFont.truetype('/usr/share/fonts/opentype/inter/Inter-Bold.otf', int(150*sc))
        t='BRIEF'; bb=d.textbbox((0,0),t,font=f,spacing=0)
        tw=bb[2]-bb[0]
        d.text((S/2-tw/2-bb[0], ox+770*sc), t, font=f, fill=TEXT)
    return im
def save(im,size,name,flat=False):
    out=im.resize((size,size),Image.LANCZOS)
    if flat:
        bg=Image.new('RGB',(size,size),BG); bg.paste(out,mask=out.split()[3]); out=bg
    out.save(name)
full=tile(S,0,True)
save(full,512,'icon-512.png'); save(full,192,'icon-192.png')
save(full,180,'apple-touch-icon.png',flat=True)
# maskable: full-bleed background, art inside the safe zone
m=Image.new('RGBA',(S,S),BG+(255,)); inner=tile(S,0,True).resize((int(S*0.78),int(S*0.78)),Image.LANCZOS)
m.paste(inner,(int(S*0.11),int(S*0.11)),inner); m.convert('RGB').resize((512,512),Image.LANCZOS).save('icon-maskable-512.png')
small=tile(S,0,False)
save(small,32,'favicon-32.png'); save(small,96,'badge-96.png')
